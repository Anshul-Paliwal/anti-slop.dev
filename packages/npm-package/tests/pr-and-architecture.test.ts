import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  applyFixesToWorkspace,
  generateGithubPrComment,
  runScanPipeline,
} from '../src/index.js';

function git(args: string[], cwd: string) {
  execFileSync('git', args, { cwd, stdio: 'pipe' });
}

describe('Architecture Awareness, PR Diff AI Attribution & Quality Gates', () => {
  it('detects circular dependencies (ARCH-001) and layer boundary violations (ARCH-002)', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'antislop-arch-'));
    try {
      fs.mkdirSync(path.join(tmpDir, 'src/ui'), { recursive: true });
      fs.mkdirSync(path.join(tmpDir, 'src/db'), { recursive: true });

      fs.writeFileSync(
        path.join(tmpDir, '.antislop.json'),
        JSON.stringify({
          architecture: {
            detectCircularDependencies: true,
            boundaries: [
              {
                name: 'ui-no-db',
                from: 'src/ui/**',
                disallowImportFrom: ['src/db'],
              },
            ],
          },
        })
      );

      fs.writeFileSync(
        path.join(tmpDir, 'src/db/client.ts'),
        `import { widget } from '../ui/widget';\nexport const db = () => widget;\n`
      );
      fs.writeFileSync(
        path.join(tmpDir, 'src/ui/widget.ts'),
        `import { db } from '../db/client';\nexport const widget = () => db;\n`
      );

      const res = await runScanPipeline({ targetPath: tmpDir, concurrency: 1 });
      const ruleIds = new Set(res.issues.map((i) => i.ruleId));

      expect(ruleIds.has('ARCH-001')).toBe(true);
      expect(ruleIds.has('ARCH-002')).toBe(true);
      expect(res.gateResult.passed).toBe(false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('scopes issues to PR git diff, attributes AI commits, quantifies debt hours, and generates GitHub PR comment', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'antislop-pr-'));
    try {
      git(['init', '-b', 'main'], tmpDir);
      git(['config', 'user.email', 'dev@example.com'], tmpDir);
      git(['config', 'user.name', 'Dev'], tmpDir);

      fs.writeFileSync(
        path.join(tmpDir, 'legacy.ts'),
        `export function oldCode() {\n  console.log('pre-existing');\n  return 1;\n}\n`
      );
      git(['add', '.'], tmpDir);
      git(['commit', '-m', 'chore: initial baseline'], tmpDir);

      git(['checkout', '-b', 'feat/ai-endpoint'], tmpDir);
      fs.writeFileSync(
        path.join(tmpDir, 'pr-added.ts'),
        `export function handle(cmd: string) {\n  // Execute command\n  eval(cmd);\n  debugger;\n  return cmd;\n}\n`
      );
      git(['add', '.'], tmpDir);
      git(
        [
          'commit',
          '-m',
          'feat: add handler\n\nCo-authored-by: Claude <noreply@anthropic.com>',
        ],
        tmpDir
      );

      const res = await runScanPipeline({
        targetPath: tmpDir,
        baseRef: 'main',
        headRef: 'HEAD',
        diffOnly: true,
        concurrency: 1,
      });

      expect(res.diffScoped).toBe(true);
      expect(res.maintenanceImpact.newIssuesCount).toBeGreaterThanOrEqual(2);
      expect(res.maintenanceImpact.preExistingIssuesCount).toBeGreaterThanOrEqual(1);
      expect(res.maintenanceImpact.estimatedDebtHours).toBeGreaterThan(0);
      expect(res.aiAttribution.aiAttributedCommits.length).toBe(1);
      expect(res.aiAttribution.aiAttributedCommits[0].agent).toBe('Claude Code');
      expect(res.aiAttribution.aiDebtScore).toBeGreaterThanOrEqual(25);
      expect(res.gateResult.passed).toBe(false);

      const prBody = generateGithubPrComment({
        score: res.score,
        metrics: res.metrics,
        issues: res.issues,
        aiAttribution: res.aiAttribution,
        maintenanceImpact: res.maintenanceImpact,
        gateResult: res.gateResult,
        totalFiles: res.totalProcessedFiles,
        durationMs: res.totalDurationMs,
        diffScoped: res.diffScoped,
      });

      expect(prBody).toContain('<!-- antislop-pr-report -->');
      expect(prBody).toContain('QUALITY GATE BLOCKED');
      expect(prBody).toContain('Claude Code');
      expect(prBody).toContain('Estimated Remediation Effort');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('rolls back deterministic fixes automatically when verification fails', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'antislop-verify-'));
    try {
      const targetFile = path.join(tmpDir, 'sample.ts');
      const original = `export function f() {\n  debugger;\n  return 1;\n}\n`;
      fs.writeFileSync(targetFile, original);

      const scan = await runScanPipeline({ targetPath: tmpDir, concurrency: 1 });
      const fixRes = applyFixesToWorkspace(scan.issues, tmpDir, [
        'node -e "process.exit(1)"',
      ]);

      expect(fixRes.verified).toBe(false);
      expect(fixRes.rolledBack).toBe(true);
      expect(fs.readFileSync(targetFile, 'utf-8')).toBe(original);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
