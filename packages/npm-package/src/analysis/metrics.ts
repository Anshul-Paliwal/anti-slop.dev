import type { Module } from '@swc/core';
import type {
  CodebaseMetrics,
  FileMetrics,
  SlopIssue,
  SlopScoreBreakdown,
} from '@anti-slop/shared';
import { visitAst, type LineMap } from '../ast/visitor';
import { computeCyclomaticComplexity } from '../rules/logic';

function computeMaxNestingDepth(node: any, depth: number = 0): number {
  if (!node || typeof node !== 'object') return depth;
  if (Array.isArray(node)) {
    let max = depth;
    for (const item of node) {
      const d = computeMaxNestingDepth(item, depth);
      if (d > max) max = d;
    }
    return max;
  }

  const isNestingNode =
    node.type === 'IfStatement' ||
    node.type === 'ForStatement' ||
    node.type === 'ForInStatement' ||
    node.type === 'ForOfStatement' ||
    node.type === 'WhileStatement' ||
    node.type === 'TryStatement' ||
    node.type === 'SwitchStatement' ||
    node.type === 'ConditionalExpression';

  const nextDepth = isNestingNode ? depth + 1 : depth;
  let max = nextDepth;

  for (const key of Object.keys(node)) {
    if (key === 'span' || key === 'type') continue;
    const val = node[key];
    if (val && typeof val === 'object') {
      const childDepth = computeMaxNestingDepth(val, nextDepth);
      if (childDepth > max) max = childDepth;
    }
  }

  return max;
}

/**
 * Compute deterministic structural metrics for a single parsed file.
 */
export function computeFileMetrics(
  ast: Module,
  source: string,
  _lineMap: LineMap,
  fileIssues: SlopIssue[]
): FileMetrics {
  const lines = source.split('\n');
  let codeLines = 0;
  let commentLines = 0;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith('//') || trimmed.startsWith('/*') || trimmed.startsWith('*')) {
      commentLines++;
    } else {
      codeLines++;
    }
  }

  let functionCount = 0;
  let complexitySum = 0;
  let maxCyclomaticComplexity = 0;

  visitAst(ast, (node) => {
    const isFunc =
      node.type === 'FunctionDeclaration' ||
      node.type === 'FunctionExpression' ||
      node.type === 'ArrowFunctionExpression' ||
      node.type === 'ClassMethod';

    if (isFunc && node.body) {
      functionCount++;
      const c = computeCyclomaticComplexity(node);
      complexitySum += c;
      if (c > maxCyclomaticComplexity) maxCyclomaticComplexity = c;
    }
  });

  const maxNestingDepth = computeMaxNestingDepth(ast, 0);
  const narratorCommentCount = fileIssues.filter((i) => i.ruleId === 'LOGIC-005').length;

  return {
    totalLines: lines.length,
    codeLines,
    commentLines,
    functionCount,
    avgCyclomaticComplexity:
      functionCount > 0 ? Number((complexitySum / functionCount).toFixed(2)) : 1,
    maxCyclomaticComplexity,
    maxNestingDepth,
    narratorCommentCount,
  };
}

/**
 * Aggregate per-file metrics across a workspace scan.
 */
export function aggregateCodebaseMetrics(
  fileMetrics: FileMetrics[],
  issues: SlopIssue[]
): CodebaseMetrics {
  const totalLines = fileMetrics.reduce((s, m) => s + m.totalLines, 0);
  const codeLines = fileMetrics.reduce((s, m) => s + m.codeLines, 0);
  const commentLines = fileMetrics.reduce((s, m) => s + m.commentLines, 0);
  const functionCount = fileMetrics.reduce((s, m) => s + m.functionCount, 0);
  const weightedComplexity = fileMetrics.reduce(
    (s, m) => s + m.avgCyclomaticComplexity * m.functionCount,
    0
  );

  return {
    totalLines,
    codeLines,
    commentLines,
    functionCount,
    avgCyclomaticComplexity:
      functionCount > 0 ? Number((weightedComplexity / functionCount).toFixed(2)) : 1,
    maxCyclomaticComplexity: fileMetrics.reduce(
      (max, m) => Math.max(max, m.maxCyclomaticComplexity),
      0
    ),
    maxNestingDepth: fileMetrics.reduce((max, m) => Math.max(max, m.maxNestingDepth), 0),
    duplicateBlockCount: issues.filter((i) => i.ruleId === 'ARTIFACT-005').length,
    narratorCommentCount: issues.filter((i) => i.ruleId === 'LOGIC-005').length,
    fixableIssueCount: issues.filter((i) => Boolean(i.fix)).length,
    architectureViolationCount: issues.filter((i) => i.category === 'architecture').length,
  };
}

/**
 * Compute a deterministic, explainable Slop Index (0 = clean, 100 = severe slop).
 */
export function computeSlopScore(
  issues: SlopIssue[],
  metrics: CodebaseMetrics,
  totalFiles: number
): SlopScoreBreakdown {
  const scale = Math.max(1, Math.sqrt(Math.max(1, totalFiles)));

  const weightFor = (issue: SlopIssue) =>
    issue.severity === 'error' ? 12 : issue.severity === 'warning' ? 5 : 2;

  const sumByCategory = (category: SlopIssue['category'], excludeRule?: string) =>
    issues
      .filter((i) => i.category === category && i.ruleId !== excludeRule)
      .reduce((sum, i) => sum + weightFor(i), 0);

  const cap = (n: number, max: number) => Math.min(max, Math.round(n));

  const penalties = {
    artifact: cap(sumByCategory('artifact', 'ARTIFACT-005') / scale, 20),
    logic: cap(sumByCategory('logic') / scale, 20),
    security: cap(sumByCategory('security') / scale, 25),
    tailwind: cap(sumByCategory('tailwind-css') / scale, 10),
    component: cap(sumByCategory('component') / scale, 15),
    clones: cap((metrics.duplicateBlockCount * 7) / scale, 15),
    complexity: cap(
      Math.max(0, metrics.avgCyclomaticComplexity - 4) * 2 +
        Math.max(0, metrics.maxNestingDepth - 4) * 1.5,
      15
    ),
    architecture: cap(sumByCategory('architecture') / scale, 15),
  };

  const rawTotal =
    penalties.artifact +
    penalties.logic +
    penalties.security +
    penalties.tailwind +
    penalties.component +
    penalties.clones +
    penalties.complexity +
    penalties.architecture;

  const slopIndex = Math.min(100, Math.round(rawTotal));

  const grade: SlopScoreBreakdown['grade'] =
    slopIndex <= 10
      ? 'A'
      : slopIndex <= 25
      ? 'B'
      : slopIndex <= 45
      ? 'C'
      : slopIndex <= 70
      ? 'D'
      : 'F';

  return {
    slopIndex,
    grade,
    penalties,
  };
}
