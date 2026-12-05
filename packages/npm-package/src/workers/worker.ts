import { parentPort } from 'node:worker_threads';
import fs from 'node:fs';
import { performance } from 'node:perf_hooks';
import {
  ExtractedImport,
  FileMetrics,
  FunctionFingerprint,
  SlopIssue,
  WorkerBatchResult,
  WorkerInboundMessage,
  WorkerOutboundMessage,
} from '@anti-slop/shared';
import { parseSource } from '../ast/parser';
import { buildLineMap } from '../ast/visitor';
import { executeRules } from '../rules';
import { extractFunctionFingerprints } from '../analysis/clone-detector';
import { extractImportsFromAst } from '../analysis/import-audit';
import { computeFileMetrics } from '../analysis/metrics';

if (!parentPort) {
  throw new Error('anti-slop worker must be spawned via Node.js worker_threads');
}

parentPort.on('message', async (message: WorkerInboundMessage) => {
  if (!parentPort) return;

  if (message.type === 'SHUTDOWN') {
    process.exit(0);
  }

  if (message.type === 'PROCESS_BATCH') {
    const { batchId, files } = message.payload;
    const startTime = performance.now();
    const issues: SlopIssue[] = [];
    const fingerprints: FunctionFingerprint[] = [];
    const imports: ExtractedImport[] = [];
    const fileMetrics: FileMetrics[] = [];
    const errors: Array<{ file: string; message: string }> = [];
    let processedFiles = 0;

    try {
      for (const file of files) {
        try {
          const source = await fs.promises.readFile(file.absolutePath, 'utf-8');
          const parseResult = parseSource(source, file.absolutePath);

          if (parseResult.ast) {
            const lineMap = buildLineMap(source);
            const fileIssues = executeRules(
              parseResult.ast,
              source,
              file.relativePath,
              lineMap
            );

            issues.push(...fileIssues);
            fingerprints.push(
              ...extractFunctionFingerprints(parseResult.ast, file.relativePath, lineMap)
            );
            imports.push(
              ...extractImportsFromAst(
                parseResult.ast,
                file.relativePath,
                file.absolutePath,
                lineMap
              )
            );
            fileMetrics.push(
              computeFileMetrics(parseResult.ast, source, lineMap, fileIssues)
            );
          } else if (parseResult.error) {
            errors.push({
              file: file.relativePath,
              message: `Parse error: ${parseResult.error}`,
            });
          }

          processedFiles++;
        } catch (err: any) {
          errors.push({
            file: file.relativePath,
            message: err?.message || 'Failed to read file',
          });
        }
      }

      const durationMs = Math.round(performance.now() - startTime);

      const result: WorkerBatchResult = {
        batchId,
        processedFiles,
        durationMs,
        issues,
        fingerprints,
        imports,
        fileMetrics,
        errors,
      };

      const response: WorkerOutboundMessage = {
        type: 'BATCH_SUCCESS',
        payload: result,
      };

      parentPort.postMessage(response);
    } catch (fatalErr: any) {
      const errorResponse: WorkerOutboundMessage = {
        type: 'BATCH_ERROR',
        batchId,
        error: fatalErr?.message || 'Fatal worker thread error',
      };
      parentPort.postMessage(errorResponse);
    }
  }
});

const readyMessage: WorkerOutboundMessage = { type: 'WORKER_READY' };
parentPort.postMessage(readyMessage);
