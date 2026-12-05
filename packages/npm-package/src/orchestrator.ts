import { performance } from 'node:perf_hooks';
import path from 'node:path';
import type {
  AiDebtAttribution,
  AntiSlopProjectConfig,
  CodebaseMetrics,
  FileDiscoveryResult,
  MaintenanceImpact,
  QualityGateResult,
  ScanOptions,
  SlopIssue,
  SlopScoreBreakdown,
  WorkerBatchResult,
} from '@anti-slop/shared';
import { discoverFiles } from './discovery';
import { createFileBatches, getDefaultConcurrency, WorkerPool } from './workers';
import { logger } from './utils/logger';
import { detectCrossFileClones } from './analysis/clone-detector';
import { auditImports } from './analysis/import-audit';
import { detectArchitectureViolations } from './analysis/architecture';
import {
  analyzeGitDiffAndAttribution,
  tagDiffIssuesAndImpact,
} from './analysis/git-diff';
import { evaluateQualityGate } from './analysis/gate';
import { aggregateCodebaseMetrics, computeSlopScore } from './analysis/metrics';
import { loadProjectConfig } from './config/loader';
import { applyFixesToWorkspace, type FixApplicationResult } from './fixer/autofix';

export interface PipelineResult {
  discovery: FileDiscoveryResult;
  batchResults: WorkerBatchResult[];
  issues: SlopIssue[];
  totalProcessedFiles: number;
  totalDurationMs: number;
  metrics: CodebaseMetrics;
  score: SlopScoreBreakdown;
  projectConfig: AntiSlopProjectConfig;
  aiAttribution: AiDebtAttribution;
  maintenanceImpact: MaintenanceImpact;
  gateResult: QualityGateResult;
  diffScoped: boolean;
  fixResult?: FixApplicationResult;
}

/**
 * Execute the full AntiSlop discovery, parallel AST analysis, cross-file & architecture audit,
 * git-diff AI attribution, quality gate evaluation, and deterministic scoring pipeline.
 */
export async function runScanPipeline(options: ScanOptions): Promise<PipelineResult> {
  const pipelineStart = performance.now();
  const concurrency = options.concurrency ?? getDefaultConcurrency();
  const resolvedTarget = path.resolve(process.cwd(), options.targetPath || '.');
  const { config: projectConfig } = loadProjectConfig(resolvedTarget, options.configPath);

  const mergedOptions: ScanOptions = {
    ...options,
    ignorePatterns: [
      ...(projectConfig.ignore ?? []),
      ...(options.ignorePatterns ?? []),
    ],
  };

  if (options.verbose) {
    logger.banner();
    logger.info(`Scanning target: "${options.targetPath || process.cwd()}"`);
  }

  const discovery = await discoverFiles(mergedOptions);

  if (options.verbose || options.dryRun) {
    logger.printDiscoverySummary(discovery, concurrency);
  }

  const emptyMetrics: CodebaseMetrics = {
    totalLines: 0,
    codeLines: 0,
    commentLines: 0,
    functionCount: 0,
    avgCyclomaticComplexity: 1,
    maxCyclomaticComplexity: 0,
    maxNestingDepth: 0,
    duplicateBlockCount: 0,
    narratorCommentCount: 0,
    fixableIssueCount: 0,
    architectureViolationCount: 0,
  };
  const emptyScore: SlopScoreBreakdown = {
    slopIndex: 0,
    grade: 'A',
    penalties: {
      artifact: 0,
      logic: 0,
      security: 0,
      tailwind: 0,
      component: 0,
      clones: 0,
      complexity: 0,
      architecture: 0,
    },
  };
  const emptyAttribution: AiDebtAttribution = {
    aiAttributedCommits: [],
    aiDebtScore: 0,
    signals: {
      narratorComments: 0,
      unusedSpeculativeImports: 0,
      clonedHelpers: 0,
      placeholderStubs: 0,
      defensiveEmptyCatches: 0,
    },
  };
  const emptyImpact: MaintenanceImpact = {
    newIssuesCount: 0,
    preExistingIssuesCount: 0,
    estimatedDebtHours: 0,
    annualMaintenanceHours: 0,
    riskLevel: 'low',
  };
  const emptyGate: QualityGateResult = { passed: true, checks: [] };

  if (options.dryRun) {
    const totalDurationMs = Math.round(performance.now() - pipelineStart);
    logger.success(`Dry run completed in ${totalDurationMs}ms. Ready for Stage 2.`);
    return {
      discovery,
      batchResults: [],
      issues: [],
      totalProcessedFiles: discovery.totalCount,
      totalDurationMs,
      metrics: emptyMetrics,
      score: emptyScore,
      projectConfig,
      aiAttribution: emptyAttribution,
      maintenanceImpact: emptyImpact,
      gateResult: emptyGate,
      diffScoped: false,
    };
  }

  if (discovery.totalCount === 0) {
    logger.warn('No matching source files discovered in target path.');
    return {
      discovery,
      batchResults: [],
      issues: [],
      totalProcessedFiles: 0,
      totalDurationMs: Math.round(performance.now() - pipelineStart),
      metrics: emptyMetrics,
      score: emptyScore,
      projectConfig,
      aiAttribution: emptyAttribution,
      maintenanceImpact: emptyImpact,
      gateResult: emptyGate,
      diffScoped: false,
    };
  }

  // 2. Partition files into batches and run worker pool
  const batches = createFileBatches(discovery.files, concurrency, options.verbose);
  const pool = new WorkerPool(concurrency);
  let batchResults: WorkerBatchResult[] = [];

  try {
    await pool.initialize();
    batchResults = await pool.executeBatches(batches);
  } finally {
    await pool.terminate();
  }

  const totalProcessedFiles = batchResults.reduce((sum, r) => sum + r.processedFiles, 0);
  const workerIssues = batchResults.flatMap((r) => r.issues);
  const allFingerprints = batchResults.flatMap((r) => r.fingerprints ?? []);
  const allImports = batchResults.flatMap((r) => r.imports ?? []);
  const allFileMetrics = batchResults.flatMap((r) => r.fileMetrics ?? []);

  const baseDir =
    discovery.totalCount === 1 && discovery.files[0]
      ? path.dirname(discovery.files[0].absolutePath)
      : resolvedTarget;

  // 3. Cross-file & repository architecture audits
  const cloneIssues = detectCrossFileClones(allFingerprints);
  const importIssues = auditImports(allImports);
  const gitContext = analyzeGitDiffAndAttribution(
    baseDir,
    options.baseRef,
    options.headRef || 'HEAD'
  );
  const archRoot = gitContext.isGitRepo ? gitContext.repoRoot : baseDir;
  const archIssues = detectArchitectureViolations(allImports, archRoot, projectConfig);

  let rawIssues = [...workerIssues, ...cloneIssues, ...importIssues, ...archIssues];

  // 4. Git diff scoping, AI debt attribution, and maintenance impact quantification
  const rawMetrics = aggregateCodebaseMetrics(allFileMetrics, rawIssues);
  const {
    issues: taggedIssues,
    aiAttribution,
    maintenanceImpact,
  } = tagDiffIssuesAndImpact(rawIssues, gitContext, baseDir, rawMetrics);

  const diffScoped =
    Boolean(options.baseRef || options.diffOnly) &&
    gitContext.isGitRepo &&
    gitContext.changedFiles.size > 0;

  const finalIssues = options.diffOnly && diffScoped
    ? taggedIssues.filter((i) => i.introducedInDiff)
    : taggedIssues;

  // 5. Optional deterministic auto-fix + verification pass
  let fixResult: FixApplicationResult | undefined;
  if (options.fix) {
    const verifyCommands = options.verify
      ? projectConfig.verifyCommands ?? []
      : [];
    fixResult = applyFixesToWorkspace(finalIssues, baseDir, verifyCommands);
  }

  // 6. Compute deterministic metrics, Slop Index, and CI/CD Quality Gate
  const metrics = aggregateCodebaseMetrics(allFileMetrics, finalIssues);
  const score = computeSlopScore(finalIssues, metrics, totalProcessedFiles);
  const gateConfig = {
    ...(projectConfig.gate ?? {}),
    ...(options.gateOverrides ?? {}),
  };
  const gateResult = evaluateQualityGate(
    finalIssues,
    score,
    maintenanceImpact,
    gateConfig,
    diffScoped
  );

  const totalDurationMs = Math.round(performance.now() - pipelineStart);

  if (options.verbose) {
    logger.success(
      `Dispatched ${batches.length} batch(es) across ${concurrency} workers. Processed ${totalProcessedFiles} files in ${totalDurationMs}ms.`
    );
  }

  return {
    discovery,
    batchResults,
    issues: finalIssues,
    totalProcessedFiles,
    totalDurationMs,
    metrics,
    score,
    projectConfig,
    aiAttribution,
    maintenanceImpact,
    gateResult,
    diffScoped,
    fixResult,
  };
}
