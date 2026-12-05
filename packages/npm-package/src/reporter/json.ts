import fs from 'node:fs';
import path from 'node:path';
import type {
  AiDebtAttribution,
  CodebaseMetrics,
  MaintenanceImpact,
  QualityGateResult,
  SlopIssue,
  SlopScoreBreakdown,
} from '@anti-slop/shared';

export interface JsonScanReport {
  schemaVersion: '1.1.0';
  generatedAt: string;
  targetPath: string;
  totalFiles: number;
  durationMs: number;
  diffScoped?: boolean;
  score: SlopScoreBreakdown;
  metrics: CodebaseMetrics;
  aiAttribution?: AiDebtAttribution;
  maintenanceImpact?: MaintenanceImpact;
  gateResult?: QualityGateResult;
  summary: {
    totalIssues: number;
    errors: number;
    warnings: number;
    info: number;
    fixable: number;
  };
  issues: SlopIssue[];
}

export function generateJsonReport(
  issues: SlopIssue[],
  totalFiles: number,
  durationMs: number,
  score: SlopScoreBreakdown,
  metrics: CodebaseMetrics,
  targetPath: string = '.',
  extras?: {
    diffScoped?: boolean;
    aiAttribution?: AiDebtAttribution;
    maintenanceImpact?: MaintenanceImpact;
    gateResult?: QualityGateResult;
  }
): string {
  const payload: JsonScanReport = {
    schemaVersion: '1.1.0',
    generatedAt: new Date().toISOString(),
    targetPath,
    totalFiles,
    durationMs,
    ...(extras?.diffScoped !== undefined ? { diffScoped: extras.diffScoped } : {}),
    score,
    metrics,
    ...(extras?.aiAttribution ? { aiAttribution: extras.aiAttribution } : {}),
    ...(extras?.maintenanceImpact ? { maintenanceImpact: extras.maintenanceImpact } : {}),
    ...(extras?.gateResult ? { gateResult: extras.gateResult } : {}),
    summary: {
      totalIssues: issues.length,
      errors: issues.filter((i) => i.severity === 'error').length,
      warnings: issues.filter((i) => i.severity === 'warning').length,
      info: issues.filter((i) => i.severity === 'info' || i.severity === 'hint').length,
      fixable: issues.filter((i) => Boolean(i.fix)).length,
    },
    issues,
  };

  return JSON.stringify(payload, null, 2);
}

export function writeJsonReport(
  content: string,
  outputPath: string = 'antislop-report.json'
): string {
  const resolvedPath = path.resolve(process.cwd(), outputPath);
  const dir = path.dirname(resolvedPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  fs.writeFileSync(resolvedPath, content, 'utf-8');
  return resolvedPath;
}
