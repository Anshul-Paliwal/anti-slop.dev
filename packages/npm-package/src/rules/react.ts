import type { Module } from '@swc/core';
import type { SlopIssue } from '@anti-slop/shared';
import { visitAst, offsetToLineColumn, type LineMap } from '../ast/visitor';
import type { SlopRule } from './index';
import { randomUUID } from 'node:crypto';

/**
 * REACT-001: Detect inline object literals and arrow functions passed as JSX attribute values.
 */
const inlineJsxPropRule: SlopRule = {
  id: 'REACT-001',
  category: 'component',
  severity: 'warning',
  description: 'Detect inline objects/functions in JSX props without memoization',

  check(ast: Module, _source: string, filePath: string, lineMap: LineMap): SlopIssue[] {
    const issues: SlopIssue[] = [];
    if (!/\.[jt]sx$/i.test(filePath)) return issues;

    visitAst(ast, (node) => {
      if (node.type === 'JSXAttribute' && node.value) {
        const value = node.value;

        if (value.type === 'JSXExpressionContainer' && value.expression) {
          const expr = value.expression;
          const isInlineObject = expr.type === 'ObjectExpression';
          const isInlineArrow = expr.type === 'ArrowFunctionExpression';
          const isInlineFunction = expr.type === 'FunctionExpression';

          if (isInlineObject || isInlineArrow || isInlineFunction) {
            const attrName =
              node.name?.type === 'Identifier'
                ? node.name.value
                : node.name?.name?.value || 'prop';

            const exprType = isInlineObject ? 'object literal' : 'function';
            const loc = offsetToLineColumn(lineMap, node.span.start);
            const endLoc = offsetToLineColumn(lineMap, node.span.end);

            issues.push({
              id: randomUUID(),
              ruleId: 'REACT-001',
              category: 'component',
              severity: 'warning',
              source: 'ast',
              message: `Inline ${exprType} passed to JSX prop "${attrName}"`,
              explanation:
                `Inline ${exprType}s in JSX props create new references on every render, causing unnecessary re-renders of child components. This is a frequent pattern in AI-generated React code.`,
              location: {
                file: filePath,
                line: loc.line,
                column: loc.column,
                endLine: endLoc.line,
                endColumn: endLoc.column,
              },
              remediationSuggestion: isInlineObject
                ? 'Extract the object to a constant or wrap with useMemo().'
                : 'Extract the function or wrap with useCallback().',
            });
          }
        }
      }
    });

    return issues;
  },
};

/**
 * Find the root JSXElement returned by a .map() callback, if any.
 */
function findReturnedJsxElement(fnNode: any): any | null {
  if (!fnNode?.body) return null;
  if (fnNode.body.type === 'JSXElement') return fnNode.body;
  if (fnNode.body.type === 'ParenthesisExpression' && fnNode.body.expression?.type === 'JSXElement') {
    return fnNode.body.expression;
  }
  if (
    (fnNode.body.type === 'BlockStatement' || fnNode.body.type === 'FunctionBody') &&
    Array.isArray(fnNode.body.stmts)
  ) {
    for (const stmt of fnNode.body.stmts) {
      if (stmt.type === 'ReturnStatement' && stmt.argument) {
        if (stmt.argument.type === 'JSXElement') return stmt.argument;
        if (
          stmt.argument.type === 'ParenthesisExpression' &&
          stmt.argument.expression?.type === 'JSXElement'
        ) {
          return stmt.argument.expression;
        }
      }
    }
  }
  return null;
}

/**
 * REACT-002 & REACT-003: Missing `key` prop or array index used as `key` in `.map()` JSX lists.
 */
const jsxListKeyRule: SlopRule = {
  id: 'REACT-002',
  category: 'component',
  severity: 'warning',
  description: 'Detect missing key props or array index keys inside .map() JSX renders',

  check(ast: Module, _source: string, filePath: string, lineMap: LineMap): SlopIssue[] {
    if (!/\.[jt]sx$/i.test(filePath)) return [];
    const issues: SlopIssue[] = [];

    visitAst(ast, (node) => {
      if (
        node.type !== 'CallExpression' ||
        node.callee?.type !== 'MemberExpression' ||
        node.callee.property?.type !== 'Identifier' ||
        node.callee.property.value !== 'map'
      ) {
        return;
      }

      const callback = node.arguments?.[0]?.expression;
      if (
        !callback ||
        (callback.type !== 'ArrowFunctionExpression' && callback.type !== 'FunctionExpression')
      ) {
        return;
      }

      const jsxEl = findReturnedJsxElement(callback);
      if (!jsxEl?.opening) return;

      const attrs = jsxEl.opening.attributes || [];
      const keyAttr = attrs.find(
        (a: any) =>
          a.type === 'JSXAttribute' &&
          a.name?.type === 'Identifier' &&
          a.name.value === 'key'
      );

      if (!keyAttr) {
        const loc = offsetToLineColumn(lineMap, jsxEl.opening.span.start);
        const endLoc = offsetToLineColumn(lineMap, jsxEl.opening.span.end);
        issues.push({
          id: randomUUID(),
          ruleId: 'REACT-002',
          category: 'component',
          severity: 'warning',
          source: 'ast',
          message: 'Missing "key" prop on JSX element returned from .map()',
          explanation:
            'Elements rendered inside .map() need a stable unique key prop so React can reconcile list updates cleanly.',
          location: {
            file: filePath,
            line: loc.line,
            column: loc.column,
            endLine: endLoc.line,
            endColumn: endLoc.column,
          },
          remediationSuggestion: 'Add a stable unique key prop (e.g. key={item.id}).',
        });
        return;
      }

      // Check if key uses the .map() index parameter (2nd param)
      const params = callback.params || [];
      const indexParam = params[1]?.type === 'Identifier'
        ? params[1].value
        : params[1]?.pat?.type === 'Identifier'
        ? params[1].pat.value
        : null;

      if (
        indexParam &&
        keyAttr.value?.type === 'JSXExpressionContainer' &&
        keyAttr.value.expression?.type === 'Identifier' &&
        keyAttr.value.expression.value === indexParam
      ) {
        const loc = offsetToLineColumn(lineMap, keyAttr.span.start);
        const endLoc = offsetToLineColumn(lineMap, keyAttr.span.end);
        issues.push({
          id: randomUUID(),
          ruleId: 'REACT-003',
          category: 'component',
          severity: 'info',
          source: 'ast',
          message: `Array index "${indexParam}" used as React key prop`,
          explanation:
            'Using array indices as keys causes subtle state/UI bugs when list items are reordered, inserted, or deleted.',
          location: {
            file: filePath,
            line: loc.line,
            column: loc.column,
            endLine: endLoc.line,
            endColumn: endLoc.column,
          },
          remediationSuggestion: 'Use a stable domain identifier (e.g. item.id) instead of the array index.',
        });
      }
    });

    return issues;
  },
};

/**
 * REACT-004: Detect useEffect() calls with missing dependency array that call a React state setter.
 */
const useEffectMissingDepsRule: SlopRule = {
  id: 'REACT-004',
  category: 'component',
  severity: 'warning',
  description: 'Detect useEffect without dependency array calling state setters',

  check(ast: Module, _source: string, filePath: string, lineMap: LineMap): SlopIssue[] {
    if (!/\.[jt]sx?$/i.test(filePath)) return [];
    const issues: SlopIssue[] = [];

    visitAst(ast, (node) => {
      if (
        node.type !== 'CallExpression' ||
        node.callee?.type !== 'Identifier' ||
        node.callee.value !== 'useEffect'
      ) {
        return;
      }

      // If 2nd argument (dependency array) is present, skip
      if (Array.isArray(node.arguments) && node.arguments.length >= 2) {
        return;
      }

      const effectFn = node.arguments?.[0]?.expression;
      if (!effectFn) return;

      let callsSetter = false;
      visitAst({ ...ast, body: [effectFn] }, (inner) => {
        if (
          inner.type === 'CallExpression' &&
          inner.callee?.type === 'Identifier' &&
          /^set[A-Z]/.test(inner.callee.value)
        ) {
          callsSetter = true;
        }
      });

      if (callsSetter) {
        const loc = offsetToLineColumn(lineMap, node.span.start);
        const endLoc = offsetToLineColumn(lineMap, node.span.end);
        issues.push({
          id: randomUUID(),
          ruleId: 'REACT-004',
          category: 'component',
          severity: 'error',
          source: 'ast',
          message: 'useEffect() updates React state without a dependency array (infinite render risk)',
          explanation:
            'Calling a setState function inside useEffect without a dependency array triggers a state update on every render, causing an infinite loop.',
          location: {
            file: filePath,
            line: loc.line,
            column: loc.column,
            endLine: endLoc.line,
            endColumn: endLoc.column,
          },
          remediationSuggestion:
            'Add an explicit dependency array (e.g. `[]` or `[dep]`) as the second argument to useEffect().',
        });
      }
    });

    return issues;
  },
};

export const reactRules: SlopRule[] = [
  inlineJsxPropRule,
  jsxListKeyRule,
  useEffectMissingDepsRule,
];
