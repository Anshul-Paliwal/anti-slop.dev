import type { Module } from '@swc/core';
import type { FunctionFingerprint, SlopIssue } from '@anti-slop/shared';
import { createHash, randomUUID } from 'node:crypto';
import { visitAst, offsetToLineColumn, type LineMap } from '../ast/visitor';

const MIN_CLONE_NODE_COUNT = 14;

/**
 * Serialize an AST subtree into a canonical structural signature.
 * Identifier names and literal values are normalized so renamed copy-paste clones
 * produce identical hashes.
 */
function canonicalizeAst(node: any, counter: { count: number }): string {
  if (node === null || node === undefined) return 'null';
  if (typeof node !== 'object') return typeof node;
  if (Array.isArray(node)) {
    return `[${node.map((item) => canonicalizeAst(item, counter)).join(',')}]`;
  }

  counter.count++;
  const type = node.type || 'Obj';

  // Erase concrete identifier names and literal values
  if (type === 'Identifier') return 'Id';
  if (type === 'StringLiteral') return 'Str';
  if (type === 'NumericLiteral') return 'Num';
  if (type === 'BooleanLiteral') return 'Bool';

  const parts: string[] = [type];
  if (typeof node.operator === 'string') {
    parts.push(`op=${node.operator}`);
  }
  if (typeof node.kind === 'string') {
    parts.push(`kind=${node.kind}`);
  }

  const keys = Object.keys(node).sort();
  for (const key of keys) {
    if (
      key === 'span' ||
      key === 'type' ||
      key === 'operator' ||
      key === 'kind' ||
      key === 'raw' ||
      key === 'value' ||
      key === 'ctxt'
    ) {
      continue;
    }
    const val = node[key];
    if (val && typeof val === 'object') {
      parts.push(`${key}:${canonicalizeAst(val, counter)}`);
    } else if (typeof val === 'boolean') {
      parts.push(`${key}:${val}`);
    }
  }

  return `(${parts.join('|')})`;
}

/**
 * Extract structural AST fingerprints for all substantial functions and components in a module.
 */
export function extractFunctionFingerprints(
  ast: Module,
  filePath: string,
  lineMap: LineMap
): FunctionFingerprint[] {
  const fingerprints: FunctionFingerprint[] = [];

  visitAst(ast, (node, parent) => {
    const isFunc =
      node.type === 'FunctionDeclaration' ||
      node.type === 'FunctionExpression' ||
      node.type === 'ArrowFunctionExpression' ||
      node.type === 'ClassMethod';

    if (!isFunc || !node.body) return;

    const counter = { count: 0 };
    const canonical = canonicalizeAst(node.body, counter);
    if (counter.count < MIN_CLONE_NODE_COUNT) return;

    let name = '<anonymous>';
    if (node.identifier?.value) {
      name = node.identifier.value;
    } else if (node.key?.value) {
      name = node.key.value;
    } else if (parent?.type === 'VariableDeclarator' && parent.id?.type === 'Identifier') {
      name = parent.id.value;
    } else if (parent?.type === 'KeyValueProperty' && parent.key?.value) {
      name = parent.key.value;
    }

    const startLoc = offsetToLineColumn(lineMap, node.span.start);
    const endLoc = offsetToLineColumn(lineMap, node.span.end);
    const hash = createHash('sha256').update(canonical).digest('hex').slice(0, 16);

    fingerprints.push({
      hash,
      name,
      file: filePath,
      line: startLoc.line,
      endLine: endLoc.line,
      nodeCount: counter.count,
    });
  });

  return fingerprints;
}

/**
 * Group identical structural AST hashes across the workspace into ARTIFACT-005 clone findings.
 */
export function detectCrossFileClones(fingerprints: FunctionFingerprint[]): SlopIssue[] {
  const byHash = new Map<string, FunctionFingerprint[]>();

  for (const fp of fingerprints) {
    const group = byHash.get(fp.hash) || [];
    group.push(fp);
    byHash.set(fp.hash, group);
  }

  const issues: SlopIssue[] = [];

  for (const [hash, group] of byHash.entries()) {
    if (group.length < 2) continue;

    // Sort deterministically by file then line so the first occurrence is the canonical reference
    const sorted = [...group].sort((a, b) => {
      const f = a.file.localeCompare(b.file);
      return f !== 0 ? f : a.line - b.line;
    });

    const canonical = sorted[0];

    for (let i = 1; i < sorted.length; i++) {
      const dup = sorted[i];
      issues.push({
        id: randomUUID(),
        ruleId: 'ARTIFACT-005',
        category: 'artifact',
        severity: 'warning',
        source: 'cross-file',
        message: `Structural clone of "${canonical.name}" (${canonical.file}:${canonical.line}) [${dup.nodeCount} AST nodes, #${hash.slice(0, 6)}]`,
        explanation:
          'This function shares an identical normalized AST structure with another function in the codebase, a hallmark of AI-generated copy-paste helper duplication.',
        location: {
          file: dup.file,
          line: dup.line,
          column: 1,
          endLine: dup.endLine,
          endColumn: 1,
        },
        remediationSuggestion: `Consolidate "${dup.name}" with "${canonical.name}" in ${canonical.file}:${canonical.line} into a shared utility.`,
      });
    }
  }

  return issues;
}
