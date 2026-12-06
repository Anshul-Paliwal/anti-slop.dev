#!/usr/bin/env node
import path from 'node:path';
import { Command } from 'commander';
import type { OutputFormat, QualityGateConfig } from '@anti-slop/shared';
import {
  DEFAULT_DASHBOARD_URL,
  resolveEffectiveBearerToken,
} from '@anti-slop/shared';
import { runScanPipeline, type PipelineResult } from './orchestrator.js';
import { renderTerminalReport } from './reporter/terminal';
import { writeMarkdownReport } from './reporter/markdown';
import { generateJsonReport, writeJsonReport } from './reporter/json';
import { writeSarifReport } from './reporter/sarif';
import {
  generateGithubPrComment,
  upsertGithubPrComment,
} from './reporter/github-pr';
import { uploadScanToDashboard } from './reporter/uploader';
import {
  runCliAuthLogin,
  runCliAuthLogout,
  runCliAuthSignup,
  runCliAuthStatus,
} from './auth/cli-auth';
import { loadStoredAuthSession, saveStoredAuthSession } from './auth/store';
import { logger } from './utils/logger';

const program = new Command();

program
  .name('antislop')
  .description('The code quality infrastructure layer for AI-generated software')
  .version('0.3.0');

interface PipelineOutputOptions {
  format?: string;
  output?: string;
  upload?: string | boolean;
  dashboardUrl?: string;
  token?: string;
  project?: string;
  pr?: number;
  postComment?: boolean;
  repo?: string;
  githubToken?: string;
}

async function uploadPipelineResult(
  targetPath: string,
  result: PipelineResult,
  opts: PipelineOutputOptions
): Promise<void> {
  const storedSession = loadStoredAuthSession();
  const explicitToken = opts.token || process.env.ANTISLOP_TOKEN;
  const shouldAutoUpload = opts.upload !== false && (Boolean(opts.upload) || Boolean(storedSession) || Boolean(explicitToken));
  if (!shouldAutoUpload) return;

  const dashboardUrl =
    typeof opts.upload === 'string'
      ? opts.upload
      : opts.dashboardUrl ||
        process.env.ANTISLOP_DASHBOARD_URL ||
        storedSession?.dashboardUrl ||
        DEFAULT_DASHBOARD_URL;
  const token = await resolveEffectiveBearerToken(
    storedSession,
    explicitToken,
    saveStoredAuthSession
  );

  if (!token) {
    logger.warn(
      `Skipping dashboard upload: run "antislop auth login" or set ANTISLOP_TOKEN (or generate a token at ${dashboardUrl.replace(/\/+$/, '')}/dashboard/cli).`
    );
    return;
  }

  const uploaded = await uploadScanToDashboard({
    targetPath,
    projectName: opts.project,
    dashboardUrl,
    token,
    issues: result.issues,
    totalFiles: result.totalProcessedFiles,
    durationMs: result.totalDurationMs,
    vibeScore: Number((result.score.slopIndex / 100).toFixed(4)),
    metadata: {
      slopIndex: result.score.slopIndex,
      grade: result.score.grade,
      gatePassed: result.gateResult.passed,
      aiDebtScore: result.aiAttribution.aiDebtScore,
      estimatedDebtHours: result.maintenanceImpact.estimatedDebtHours,
      annualMaintenanceHours: result.maintenanceImpact.annualMaintenanceHours,
      architectureViolations: result.metrics.architectureViolationCount ?? 0,
      newIssuesCount: result.maintenanceImpact.newIssuesCount,
      fixableCount: result.metrics.fixableIssueCount,
      ...(opts.pr ? { prNumber: opts.pr } : {}),
    },
  });

  const cleanBase = dashboardUrl
    .replace(/\/+$/, '')
    .replace(/\/api\/scans(?:\/ingest)?$/i, '');
  logger.success(
    `Synced ${uploaded.issueCount} issue(s) to audit queue: ${cleanBase}/dashboard/reports/${uploaded.scanRunId}`
  );
}

async function handlePipelineOutputs(
  targetPath: string,
  result: PipelineResult,
  opts: PipelineOutputOptions
) {
  const format = (opts.format || 'terminal') as OutputFormat;

  if (result.fixResult) {
    if (result.fixResult.rolledBack) {
      logger.error(
        `Auto-fix rolled back because verification failed: ${result.fixResult.verificationError}`
      );
    } else if (result.fixResult.fixesApplied > 0) {
      logger.success(
        `Applied ${result.fixResult.fixesApplied} deterministic fix(es) across ${result.fixResult.filesModified} file(s)${
          result.fixResult.verified ? ' (verified ✔)' : ''
        }.`
      );
    }
  }

  if (result.discovery.totalCount > 0) {
    const jsonString = generateJsonReport(
      result.issues,
      result.totalProcessedFiles,
      result.totalDurationMs,
      result.score,
      result.metrics,
      targetPath,
      {
        diffScoped: result.diffScoped,
        aiAttribution: result.aiAttribution,
        maintenanceImpact: result.maintenanceImpact,
        gateResult: result.gateResult,
      }
    );

    if (format === 'json') {
      if (opts.output) {
        const p = writeJsonReport(jsonString, opts.output);
        logger.success(`JSON report written to ${p}`);
      } else {
        console.log(jsonString);
      }
    } else if (format === 'sarif') {
      const sarifPath = writeSarifReport(result.issues, opts.output || 'antislop.sarif');
      logger.success(`SARIF report written to ${sarifPath}`);
    } else if (format === 'github-pr') {
      const commentBody = generateGithubPrComment({
        score: result.score,
        metrics: result.metrics,
        issues: result.issues,
        aiAttribution: result.aiAttribution,
        maintenanceImpact: result.maintenanceImpact,
        gateResult: result.gateResult,
        totalFiles: result.totalProcessedFiles,
        durationMs: result.totalDurationMs,
        diffScoped: result.diffScoped,
      });
      if (opts.output) {
        const p = writeMarkdownReport(
          result.issues,
          opts.output,
          result.totalProcessedFiles,
          result.totalDurationMs,
          result.score,
          result.metrics
        );
        logger.success(`Report written to ${p}`);
      } else {
        console.log(commentBody);
      }
    } else {
      renderTerminalReport(
        result.issues,
        result.totalProcessedFiles,
        result.totalDurationMs,
        result.score,
        result.metrics
      );

      if (format === 'markdown' || opts.output) {
        const outputPath = opts.output || 'antislop-report.md';
        const reportPath = writeMarkdownReport(
          result.issues,
          outputPath,
          result.totalProcessedFiles,
          result.totalDurationMs,
          result.score,
          result.metrics
        );
        logger.success(`Report written to ${reportPath}`);
      }
    }

    if (opts.postComment) {
      const repo = opts.repo || process.env.GITHUB_REPOSITORY;
      const prNumber =
        opts.pr ||
        (process.env.GITHUB_PR_NUMBER ? parseInt(process.env.GITHUB_PR_NUMBER, 10) : undefined);
      const token = opts.githubToken || process.env.GITHUB_TOKEN;

      if (!repo || !prNumber || !token) {
        logger.warn(
          'Skipping PR comment upload: require --repo (or GITHUB_REPOSITORY), --pr (or GITHUB_PR_NUMBER), and --github-token (or GITHUB_TOKEN).'
        );
      } else {
        const body = generateGithubPrComment({
          score: result.score,
          metrics: result.metrics,
          issues: result.issues,
          aiAttribution: result.aiAttribution,
          maintenanceImpact: result.maintenanceImpact,
          gateResult: result.gateResult,
          totalFiles: result.totalProcessedFiles,
          durationMs: result.totalDurationMs,
          diffScoped: result.diffScoped,
        });
        const commentRes = await upsertGithubPrComment({ repo, prNumber, token, body });
        if (commentRes.ok) {
          logger.success(`GitHub PR comment ${commentRes.action}: ${commentRes.commentUrl}`);
        } else {
          logger.warn(`Failed to post GitHub PR comment: ${commentRes.error}`);
        }
      }
    }

    await uploadPipelineResult(targetPath, result, opts);
  }
}

program
  .command('scan [path]')
  .description('Scan a workspace or file for AI slop, security risks, and architecture issues')
  .option('-o, --output <file>', 'Output report file path')
  .option('-f, --format <format>', 'Output format: terminal | markdown | json | sarif | github-pr', 'terminal')
  .option('--fix', 'Apply deterministic AST fixes in place (0 AI calls)', false)
  .option('--verify', 'Run project verifyCommands after --fix and roll back on failure', false)
  .option('--base <ref>', 'Git base ref for diff-aware PR debt attribution (e.g. origin/main)')
  .option('--head <ref>', 'Git head ref (default: HEAD)', 'HEAD')
  .option('--diff-only', 'Restrict output and gates to changes introduced in the git diff', false)
  .option('--config <file>', 'Path to .antislop.json config')
  .option('-c, --concurrency <number>', 'Number of concurrent worker threads', (val) => parseInt(val, 10))
  .option('-e, --extensions <exts...>', 'Custom file extensions to include')
  .option('--ignore <patterns...>', 'Additional ignore patterns')
  .option('--max-file-size <kb>', 'Maximum file size in KB to analyze (default: 1024)', (val) => parseInt(val, 10))
  .option('--upload [url]', `Upload scan results to AntiSlop dashboard (auto-enabled when signed in; defaults to ${DEFAULT_DASHBOARD_URL})`)
  .option('--no-upload', 'Skip automatic dashboard upload even when signed in')
  .option('--dashboard-url <url>', 'Dashboard base URL when using --upload without an inline URL')
  .option('--token <token>', 'Dashboard sync token (prefer ANTISLOP_TOKEN env var to avoid shell history)')
  .option('--project <name>', 'Project name for uploaded dashboard scan')
  .option('--fail-on-error', 'Exit non-zero if error-severity issues are found', false)
  .option('--dry-run', 'Run Stage 1 discovery without full analysis', false)
  .option('--verbose', 'Show detailed diagnostic timings and worker logs', false)
  .action(async (targetPath = '.', options) => {
    try {
      const uploadUrl =
        typeof options.upload === 'string' ? options.upload : options.dashboardUrl;
      const result = await runScanPipeline({
        targetPath,
        output: options.output,
        format: options.format,
        fix: Boolean(options.fix),
        verify: Boolean(options.verify),
        baseRef: options.base,
        headRef: options.head,
        diffOnly: Boolean(options.diffOnly),
        configPath: options.config,
        concurrency: options.concurrency,
        includeExtensions: options.extensions,
        ignorePatterns: options.ignore,
        maxFileSizeKb: options.maxFileSize,
        uploadUrl,
        apiToken: options.token,
        projectName: options.project,
        dryRun: options.dryRun,
        verbose: options.verbose || options.dryRun,
      });

      if (options.dryRun) return;
      await handlePipelineOutputs(targetPath, result, options);

      if (options.failOnError && result.issues.some((i) => i.severity === 'error')) {
        process.exit(1);
      }
    } catch (err: any) {
      logger.error(err?.message || 'Scan failed with an unknown error');
      process.exit(1);
    }
  });

program
  .command('pr [path]')
  .description('Run diff-aware PR analysis, quantify AI debt impact, and post sticky GitHub PR comment')
  .option('--base <ref>', 'Git base ref (e.g. origin/main)', 'origin/main')
  .option('--head <ref>', 'Git head ref', 'HEAD')
  .option('--diff-only', 'Scope findings to PR diff lines only', true)
  .option('--post-comment', 'Post/update sticky AntiSlop report on GitHub PR', false)
  .option('--repo <owner/repo>', 'GitHub repository slug')
  .option('--pr <number>', 'GitHub Pull Request number', (val) => parseInt(val, 10))
  .option('--github-token <token>', 'GitHub API token (defaults to GITHUB_TOKEN)')
  .option('--enforce-gate', 'Exit with code 1 if CI/CD quality gate fails', true)
  .option('-f, --format <format>', 'Output format: github-pr | json | sarif | terminal', 'github-pr')
  .option('-o, --output <file>', 'Write report to file')
  .option('--upload [url]', 'Upload PR scan telemetry to AntiSlop dashboard (auto-enabled when signed in)')
  .option('--no-upload', 'Skip automatic dashboard upload even when signed in')
  .option('--dashboard-url <url>', 'Dashboard base URL when using --upload without an inline URL')
  .option('--token <token>', 'Dashboard API token (defaults to ANTISLOP_TOKEN)')
  .option('--project <name>', 'Project name for dashboard')
  .action(async (targetPath = '.', options) => {
    try {
      const uploadUrl =
        typeof options.upload === 'string' ? options.upload : options.dashboardUrl;
      const result = await runScanPipeline({
        targetPath,
        baseRef: options.base,
        headRef: options.head,
        diffOnly: Boolean(options.diffOnly),
        format: options.format,
        output: options.output,
        enforceGate: Boolean(options.enforceGate),
        postPrComment: Boolean(options.postComment),
        githubRepo: options.repo,
        prNumber: options.pr,
        githubToken: options.githubToken,
        uploadUrl,
        apiToken: options.token,
        projectName: options.project,
      });

      await handlePipelineOutputs(targetPath, result, options);

      if (options.enforceGate && !result.gateResult.passed) {
        logger.error('Quality gate BLOCKED this PR.');
        process.exit(1);
      }
    } catch (err: any) {
      logger.error(err?.message || 'PR analysis failed');
      process.exit(1);
    }
  });

program
  .command('gate [path]')
  .description('Enforce CI/CD quality gates (.antislop.json or CLI thresholds)')
  .option('--max-slop-index <n>', 'Maximum allowed Slop Index (0-100)', (v) => parseInt(v, 10))
  .option('--max-new-errors <n>', 'Maximum allowed error-severity issues', (v) => parseInt(v, 10))
  .option('--max-debt-hours <n>', 'Maximum allowed estimated debt hours', (v) => parseFloat(v))
  .option('--base <ref>', 'Optional git base ref for diff scoping')
  .option('--config <file>', 'Path to .antislop.json config')
  .option('--upload [url]', 'Upload gate result to AntiSlop dashboard (auto-enabled when signed in)')
  .option('--no-upload', 'Skip automatic dashboard upload even when signed in')
  .option('--dashboard-url <url>', 'Dashboard base URL when using --upload without an inline URL')
  .option('--token <token>', 'Dashboard API token (defaults to ANTISLOP_TOKEN)')
  .option('--project <name>', 'Project name for dashboard')
  .action(async (targetPath = '.', options) => {
    try {
      const gateOverrides: QualityGateConfig = {};
      if (options.maxSlopIndex !== undefined) gateOverrides.maxSlopIndex = options.maxSlopIndex;
      if (options.maxNewErrors !== undefined) gateOverrides.maxNewErrors = options.maxNewErrors;
      if (options.maxDebtHours !== undefined) gateOverrides.maxMaintenanceHours = options.maxDebtHours;

      const uploadUrl =
        typeof options.upload === 'string' ? options.upload : options.dashboardUrl;
      const result = await runScanPipeline({
        targetPath,
        baseRef: options.base,
        diffOnly: Boolean(options.base),
        configPath: options.config,
        enforceGate: true,
        gateOverrides,
        uploadUrl,
        apiToken: options.token,
        projectName: options.project,
      });

      await handlePipelineOutputs(targetPath, result, {
        format: 'terminal',
        upload: options.upload,
        dashboardUrl: options.dashboardUrl,
        token: options.token,
        project: options.project,
      });

      for (const check of result.gateResult.checks) {
        const prefix = check.passed ? 'PASS' : 'FAIL';
        console.log(`  [${prefix}] ${check.name}: ${check.actual} (threshold ${check.threshold})`);
      }

      if (!result.gateResult.passed) {
        logger.error('CI/CD Quality Gate failed.');
        process.exit(1);
      }
      logger.success('CI/CD Quality Gate passed.');
    } catch (err: any) {
      logger.error(err?.message || 'Quality gate failed');
      process.exit(1);
    }
  });

const authCommand = program
  .command('auth')
  .description('Authenticate CLI with Supabase using the shared dashboard auth pipeline');

authCommand
  .command('login')
  .description('Sign in via browser SSO or Supabase email/password')
  .option('--email <email>', 'Supabase account email (uses direct password auth instead of browser)')
  .option('--password <password>', 'Supabase account password (prefer prompt to avoid shell history)')
  .option('--dashboard-url <url>', `Dashboard base URL (default: ${DEFAULT_DASHBOARD_URL})`)
  .option('--no-browser', 'Prompt for email and password in terminal instead of opening browser')
  .action(async (options) => {
    try {
      await runCliAuthLogin({
        email: options.email,
        password: options.password,
        dashboardUrl: options.dashboardUrl,
        browser: options.browser,
      });
    } catch (err: any) {
      logger.error(err?.message || 'Supabase login failed');
      process.exit(1);
    }
  });

authCommand
  .command('signup')
  .description('Create a new AntiSlop Supabase account')
  .option('--email <email>', 'Account email')
  .option('--password <password>', 'Account password (min 6 chars)')
  .option('--name <fullName>', 'Display name')
  .option('--dashboard-url <url>', `Dashboard base URL (default: ${DEFAULT_DASHBOARD_URL})`)
  .action(async (options) => {
    try {
      await runCliAuthSignup({
        email: options.email,
        password: options.password,
        name: options.name,
        dashboardUrl: options.dashboardUrl,
      });
    } catch (err: any) {
      logger.error(err?.message || 'Supabase signup failed');
      process.exit(1);
    }
  });

authCommand
  .command('status')
  .alias('whoami')
  .description('Show current Supabase authentication state')
  .action(async () => {
    try {
      await runCliAuthStatus();
    } catch (err: any) {
      logger.error(err?.message || 'Failed to read auth status');
      process.exit(1);
    }
  });

authCommand
  .command('logout')
  .description('Sign out of Supabase and revoke local CLI credentials')
  .action(async () => {
    try {
      await runCliAuthLogout();
    } catch (err: any) {
      logger.error(err?.message || 'Logout failed');
      process.exit(1);
    }
  });

program.parseAsync(process.argv);
