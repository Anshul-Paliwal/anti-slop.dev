import type {
  MaintenanceImpact,
  QualityGateConfig,
  QualityGateResult,
  SlopIssue,
  SlopScoreBreakdown,
} from '@anti-slop/shared';

export const DEFAULT_QUALITY_GATE: Required<QualityGateConfig> = {
  maxSlopIndex: 55,
  maxNewErrors: 0,
  maxNewClones: 0,
  maxArchitectureViolations: 0,
  failOnSecurity: true,
  maxMaintenanceHours: 8,
};

/**
 * Evaluate CI/CD quality gates against scan score, issues, and maintenance impact.
 */
export function evaluateQualityGate(
  issues: SlopIssue[],
  score: SlopScoreBreakdown,
  maintenanceImpact: MaintenanceImpact,
  config: QualityGateConfig = {},
  diffScoped: boolean = false
): QualityGateResult {
  const gate: Required<QualityGateConfig> = {
    ...DEFAULT_QUALITY_GATE,
    ...config,
  };

  const scopedIssues = diffScoped
    ? issues.filter((i) => i.introducedInDiff)
    : issues;

  const newErrors = scopedIssues.filter((i) => i.severity === 'error').length;
  const newClones = scopedIssues.filter((i) => i.ruleId === 'ARTIFACT-005').length;
  const securityErrors = scopedIssues.filter(
    (i) => i.category === 'security' && i.severity === 'error'
  ).length;
  const archViolations = scopedIssues.filter(
    (i) => i.category === 'architecture'
  ).length;

  const checks: QualityGateResult['checks'] = [
    {
      name: 'Slop Index',
      passed: score.slopIndex <= gate.maxSlopIndex,
      actual: score.slopIndex,
      threshold: `<= ${gate.maxSlopIndex}`,
    },
    {
      name: diffScoped ? 'New Errors in Diff' : 'Error-Severity Issues',
      passed: newErrors <= gate.maxNewErrors,
      actual: newErrors,
      threshold: `<= ${gate.maxNewErrors}`,
    },
    {
      name: diffScoped ? 'New Structural Clones' : 'Structural Clones',
      passed: newClones <= gate.maxNewClones,
      actual: newClones,
      threshold: `<= ${gate.maxNewClones}`,
    },
    {
      name: 'Architecture Violations',
      passed: archViolations <= gate.maxArchitectureViolations,
      actual: archViolations,
      threshold: `<= ${gate.maxArchitectureViolations}`,
    },
    {
      name: 'Estimated Debt Added (hrs)',
      passed: maintenanceImpact.estimatedDebtHours <= gate.maxMaintenanceHours,
      actual: maintenanceImpact.estimatedDebtHours,
      threshold: `<= ${gate.maxMaintenanceHours}`,
    },
  ];

  if (gate.failOnSecurity) {
    checks.push({
      name: 'Critical Security Findings',
      passed: securityErrors === 0,
      actual: securityErrors,
      threshold: '0',
    });
  }

  return {
    passed: checks.every((c) => c.passed),
    checks,
  };
}
