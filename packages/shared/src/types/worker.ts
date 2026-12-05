import { DiscoveredFile } from './config';
import { CodebaseMetrics, SlopIssue } from './issue';

/**
 * Structural fingerprint of a function or component extracted from its AST.
 * Used for deterministic cross-file clone detection.
 */
export interface FunctionFingerprint {
  /** Normalized SHA-256 hash of the AST structure (excluding identifier names/literals) */
  hash: string;
  /** Function or component name */
  name: string;
  /** Relative file path */
  file: string;
  /** 1-based start line */
  line: number;
  /** 1-based end line */
  endLine: number;
  /** Number of AST nodes in the subtree */
  nodeCount: number;
}

/**
 * An import specifier extracted from a file for cross-file validation.
 */
export interface ExtractedImport {
  /** Module specifier string, e.g. './utils' or 'lodash' */
  specifier: string;
  /** Relative file path where the import appears */
  file: string;
  /** Absolute path of the containing file */
  absoluteFilePath: string;
  /** 1-based line number */
  line: number;
  /** 1-based column number */
  column: number;
  /** 1-based end line */
  endLine: number;
  /** 1-based end column */
  endColumn: number;
  /** Whether this is a relative import or package import */
  isRelative: boolean;
}

/**
 * Per-file quantitative metrics returned by a worker.
 */
export type FileMetrics = Omit<CodebaseMetrics, 'duplicateBlockCount' | 'fixableIssueCount'>;

/**
 * Payload sent to a worker thread to process a batch of files.
 */
export interface WorkerBatchTask {
  batchId: number;
  files: DiscoveredFile[];
  verbose?: boolean;
}

/**
 * Result returned by a worker thread after processing a batch.
 */
export interface WorkerBatchResult {
  batchId: number;
  processedFiles: number;
  durationMs: number;
  issues: SlopIssue[];
  fingerprints?: FunctionFingerprint[];
  imports?: ExtractedImport[];
  fileMetrics?: FileMetrics[];
  errors: Array<{
    file: string;
    message: string;
  }>;
}

/**
 * Inter-process message envelope between main thread and worker threads.
 */
export type WorkerInboundMessage =
  | { type: 'PROCESS_BATCH'; payload: WorkerBatchTask }
  | { type: 'SHUTDOWN' };

export type WorkerOutboundMessage =
  | { type: 'WORKER_READY' }
  | { type: 'BATCH_SUCCESS'; payload: WorkerBatchResult }
  | { type: 'BATCH_ERROR'; batchId: number; error: string };
