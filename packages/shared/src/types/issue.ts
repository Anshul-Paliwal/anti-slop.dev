/**
 * AntiSlop Detection Taxonomy categories.
 */
export type SlopCategory =
  | 'artifact'       // console.log, dead code, unused/hallucinated imports, duplicate helpers
  | 'logic'          // deeply nested ternaries, redundant null checks, duplicated branches
  | 'security'       // hardcoded secrets, unsafe eval, insecure defaults
  | 'tailwind-css'   // conflicting utilities, duplicate classes, ineffective combinations
  | 'component'      // unnecessary re-renders, prop drilling, missing hook deps
  | 'architecture';  // circular dependencies, layer boundary violations

/**
 * Finding severity levels.
 */
export type SlopSeverity = 'error' | 'warning' | 'info' | 'hint';

/**
 * Precise source location coordinates.
 */
export interface SourceLocation {
  file: string;
  line: number;
  column: number;
  endLine?: number;
  endColumn?: number;
}

/**
 * Deterministic source text edit (0-based UTF-16 character offsets).
 */
export interface TextEdit {
  start: number;
  end: number;
  replacement: string;
  title?: string;
}

/**
 * Normalized finding representation.
 */
export interface SlopIssue {
  /** Unique ID for this issue instance */
  id: string;
  /** Stable identifier for the rule (e.g. 'ARTIFACT-001') */
  ruleId: string;
  /** Category from the AntiSlop taxonomy */
  category: SlopCategory;
  /** Issue severity */
  severity: SlopSeverity;
  /** Short human-readable summary of the issue */
  message: string;
  /** In-depth explanation of why this pattern is problematic */
  explanation: string;
  /** Source location in the file */
  location: SourceLocation;
  /** Optional offending code snippet */
  codeSnippet?: string;
  /** Recommended remediation or proposed fix instructions */
  remediationSuggestion?: string;
  /** Optional deterministic auto-fix edit */
  fix?: TextEdit;
  /** Whether this finding came from deterministic static analysis or AI */
  source?: 'ast' | 'cross-file' | 'architecture' | 'ai';
  /** True if this issue falls on lines/files modified in the active PR/git diff */
  introducedInDiff?: boolean;
}

/**
 * Deterministic Slop Index breakdown (0 = pristine, 100 = severe slop).
 */
export interface SlopScoreBreakdown {
  /** Weighted overall Slop Index from 0 to 100 */
  slopIndex: number;
  /** Cleanliness grade derived from slopIndex */
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
  /** Individual deterministic penalty components */
  penalties: {
    artifact: number;
    logic: number;
    security: number;
    tailwind: number;
    component: number;
    clones: number;
    complexity: number;
    architecture?: number;
  };
}

/**
 * Quantitative metrics computed deterministically from AST + source.
 */
export interface CodebaseMetrics {
  totalLines: number;
  codeLines: number;
  commentLines: number;
  functionCount: number;
  avgCyclomaticComplexity: number;
  maxCyclomaticComplexity: number;
  maxNestingDepth: number;
  duplicateBlockCount: number;
  narratorCommentCount: number;
  fixableIssueCount: number;
  architectureViolationCount?: number;
}

/**
 * AI-generated technical debt attribution across git history and AST signatures.
 */
export interface AiDebtAttribution {
  aiAttributedCommits: Array<{
    sha: string;
    agent: string;
    subject: string;
  }>;
  /** 0–100 likelihood score that changes contain unreviewed AI-debt patterns */
  aiDebtScore: number;
  signals: {
    narratorComments: number;
    unusedSpeculativeImports: number;
    clonedHelpers: number;
    placeholderStubs: number;
    defensiveEmptyCatches: number;
  };
}

/**
 * Quantified maintenance impact of a PR or workspace scan.
 */
export interface MaintenanceImpact {
  newIssuesCount: number;
  preExistingIssuesCount: number;
  estimatedDebtHours: number;
  annualMaintenanceHours: number;
  riskLevel: 'low' | 'moderate' | 'high' | 'critical';
}

/**
 * Result of evaluating CI/CD quality gates.
 */
export interface QualityGateResult {
  passed: boolean;
  checks: Array<{
    name: string;
    passed: boolean;
    actual: string | number;
    threshold: string | number;
  }>;
}
