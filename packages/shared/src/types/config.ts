import { LanguageCategory } from './file-types';

export type OutputFormat = 'terminal' | 'markdown' | 'json' | 'sarif' | 'github-pr';

export interface LayerBoundaryRule {
  name: string;
  /** Path prefix or glob-like prefix for importing files */
  from: string;
  /** Disallowed import target prefixes */
  disallowImportFrom: string[];
  message?: string;
}

export interface QualityGateConfig {
  maxSlopIndex?: number;
  maxNewErrors?: number;
  maxNewClones?: number;
  maxArchitectureViolations?: number;
  failOnSecurity?: boolean;
  maxMaintenanceHours?: number;
}

export interface AntiSlopProjectConfig {
  ignore?: string[];
  gate?: QualityGateConfig;
  architecture?: {
    detectCircularDependencies?: boolean;
    boundaries?: LayerBoundaryRule[];
  };
  verifyCommands?: string[];
}

/**
 * Scan configuration and CLI execution options.
 */
export interface ScanOptions {
  /** Target root directory or file path to scan */
  targetPath: string;
  /** Custom ignore patterns in addition to built-in rules */
  ignorePatterns?: string[];
  /** Custom list of file extensions to include */
  includeExtensions?: string[];
  /** Maximum file size in kilobytes before skipping (default: 1024 KB = 1MB) */
  maxFileSizeKb?: number;
  /** Number of concurrent worker threads (default: hardware concurrency) */
  concurrency?: number;
  /** Output file path for antislop report */
  output?: string;
  /** Report output format */
  format?: OutputFormat;
  /** Apply deterministic AST auto-fixes in place */
  fix?: boolean;
  /** Run verification commands after --fix and rollback on failure */
  verify?: boolean;
  /** Git base ref for diff-aware PR analysis (e.g. origin/main) */
  baseRef?: string;
  /** Git head ref for diff-aware PR analysis (default: HEAD) */
  headRef?: string;
  /** Restrict reported issues to lines/files modified in git diff */
  diffOnly?: boolean;
  /** Optional path to .antislop.json config file */
  configPath?: string;
  /** Evaluate CI/CD quality gates */
  enforceGate?: boolean;
  /** Inline quality gate overrides */
  gateOverrides?: QualityGateConfig;
  /** Post PR summary comment to GitHub */
  postPrComment?: boolean;
  /** GitHub owner/repo (e.g. abhinxvz/anti-slop.dev) */
  githubRepo?: string;
  /** GitHub Pull Request number */
  prNumber?: number;
  /** GitHub token for PR comment / check run API */
  githubToken?: string;
  /** Upload scan summary to AntiSlop dashboard API */
  uploadUrl?: string;
  /** API token for dashboard upload */
  apiToken?: string;
  /** Optional project name for dashboard reports */
  projectName?: string;
  /** If true, executes Stage 1 file discovery only and prints inventory summary */
  dryRun?: boolean;
  /** Enable detailed diagnostic and timing logs */
  verbose?: boolean;
}

/**
 * Metadata for a discovered file ready for parsing and analysis.
 */
export interface DiscoveredFile {
  /** Absolute path on disk */
  absolutePath: string;
  /** Relative path from workspace root */
  relativePath: string;
  /** File extension (e.g. '.ts') */
  extension: string;
  /** Language category (e.g. 'typescript') */
  category: LanguageCategory;
  /** File size in bytes */
  sizeBytes: number;
}

/**
 * Result of the Stage 1 file discovery process.
 */
export interface FileDiscoveryResult {
  /** Discovered files ready for processing */
  files: DiscoveredFile[];
  /** Total matching files found */
  totalCount: number;
  /** Total skipped files (ignored or oversized) */
  ignoredCount: number;
  /** Duration of discovery phase in milliseconds */
  durationMs: number;
  /** Count of discovered files grouped by extension */
  extensionBreakdown: Record<string, number>;
}
