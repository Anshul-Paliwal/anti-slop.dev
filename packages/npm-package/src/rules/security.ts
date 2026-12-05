import type { Module } from '@swc/core';
import type { SlopIssue } from '@anti-slop/shared';
import { visitAst, offsetToLineColumn, type LineMap } from '../ast/visitor';
import type { SlopRule } from './index';
import { randomUUID } from 'node:crypto';

/**
 * Compute Shannon entropy (bits per character) for secret detection.
 */
function shannonEntropy(value: string): number {
  const counts = new Map<string, number>();
  for (const ch of value) {
    counts.set(ch, (counts.get(ch) || 0) + 1);
  }
  let entropy = 0;
  for (const count of counts.values()) {
    const p = count / value.length;
    entropy -= p * Math.log2(p);
  }
  return entropy;
}

const KNOWN_SECRET_PREFIXES: Array<{ name: string; regex: RegExp }> = [
  { name: 'OpenAI/Anthropic-style API key', regex: /^sk-[A-Za-z0-9_-]{20,}$/ },
  { name: 'Google AI / GCP API key', regex: /^AIza[0-9A-Za-z_-]{20,}$/ },
  { name: 'GitHub PAT', regex: /^(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}$/ },
  { name: 'AWS Access Key ID', regex: /^AKIA[0-9A-Z]{16}$/ },
  { name: 'Stripe live key', regex: /^(sk|rk)_live_[0-9A-Za-z]{16,}$/ },
  { name: 'Private key header', regex: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
];

const SECRET_IDENTIFIER_REGEX = /(api_?key|secret|token|password|passwd|private_?key|auth_?key|client_?secret)/i;

/**
 * SECURITY-001: Detect hardcoded secrets, API keys, and high-entropy credential literals.
 */
const hardcodedSecretRule: SlopRule = {
  id: 'SECURITY-001',
  category: 'security',
  severity: 'error',
  description: 'Detect hardcoded API keys, tokens, and high-entropy secrets',

  check(ast: Module, _source: string, filePath: string, lineMap: LineMap): SlopIssue[] {
    const issues: SlopIssue[] = [];
    const flaggedSpans = new Set<number>();

    const reportSecret = (node: any, reason: string) => {
      if (flaggedSpans.has(node.span.start)) return;
      flaggedSpans.add(node.span.start);
      const loc = offsetToLineColumn(lineMap, node.span.start);
      const endLoc = offsetToLineColumn(lineMap, node.span.end);
      issues.push({
        id: randomUUID(),
        ruleId: 'SECURITY-001',
        category: 'security',
        severity: 'error',
        source: 'ast',
        message: reason,
        explanation:
          'Hardcoded credentials in source files can be leaked via version control or client bundles. AI demos often inline keys directly instead of reading environment variables.',
        location: {
          file: filePath,
          line: loc.line,
          column: loc.column,
          endLine: endLoc.line,
          endColumn: endLoc.column,
        },
        remediationSuggestion:
          'Move this credential to an environment variable (e.g. process.env.SECRET_NAME) or a secret manager.',
      });
    };

    visitAst(ast, (node, parent) => {
      if (node.type !== 'StringLiteral' || typeof node.value !== 'string') return;
      const val = node.value.trim();
      if (val.length < 12) return;

      // Ignore URLs, file paths, and obvious placeholders
      if (/^(https?:\/\/|\/|\.\/|\.\.\/|YOUR_|INSERT_|EXAMPLE|REPLACE_)/i.test(val)) return;

      for (const prefix of KNOWN_SECRET_PREFIXES) {
        if (prefix.regex.test(val)) {
          reportSecret(node, `Hardcoded ${prefix.name} detected`);
          return;
        }
      }

      // Check identifier context (VariableDeclarator or KeyValueProperty) + entropy
      let varName = '';
      if (parent?.type === 'VariableDeclarator' && parent.id?.type === 'Identifier') {
        varName = parent.id.value;
      } else if (parent?.type === 'KeyValueProperty') {
        varName = parent.key?.value || parent.key?.name || '';
      } else if (parent?.type === 'AssignmentExpression' && parent.left?.type === 'Identifier') {
        varName = parent.left.value;
      }

      if (
        varName &&
        SECRET_IDENTIFIER_REGEX.test(varName) &&
        val.length >= 16 &&
        !/\s/.test(val) &&
        shannonEntropy(val) >= 3.4
      ) {
        reportSecret(
          node,
          `Potential hardcoded secret assigned to "${varName}" (high entropy literal)`
        );
      }
    });

    return issues;
  },
};

/**
 * SECURITY-002: Detect unsafe dynamic code execution (eval, new Function, string timers).
 */
const unsafeEvalRule: SlopRule = {
  id: 'SECURITY-002',
  category: 'security',
  severity: 'error',
  description: 'Detect eval(), new Function(), and string-argument timers',

  check(ast: Module, _source: string, filePath: string, lineMap: LineMap): SlopIssue[] {
    const issues: SlopIssue[] = [];

    visitAst(ast, (node) => {
      if (
        node.type === 'CallExpression' &&
        node.callee?.type === 'Identifier' &&
        node.callee.value === 'eval'
      ) {
        const loc = offsetToLineColumn(lineMap, node.span.start);
        const endLoc = offsetToLineColumn(lineMap, node.span.end);
        issues.push({
          id: randomUUID(),
          ruleId: 'SECURITY-002',
          category: 'security',
          severity: 'error',
          source: 'ast',
          message: 'Unsafe eval() call detected',
          explanation:
            'eval() executes arbitrary strings as code, opening critical code-injection vulnerabilities and disabling JS engine optimizations.',
          location: {
            file: filePath,
            line: loc.line,
            column: loc.column,
            endLine: endLoc.line,
            endColumn: endLoc.column,
          },
          remediationSuggestion:
            'Replace eval() with JSON.parse(), a safe expression parser, or an explicit lookup table.',
        });
      }

      if (
        node.type === 'NewExpression' &&
        node.callee?.type === 'Identifier' &&
        node.callee.value === 'Function'
      ) {
        const loc = offsetToLineColumn(lineMap, node.span.start);
        const endLoc = offsetToLineColumn(lineMap, node.span.end);
        issues.push({
          id: randomUUID(),
          ruleId: 'SECURITY-002',
          category: 'security',
          severity: 'error',
          source: 'ast',
          message: 'Unsafe new Function() constructor detected',
          explanation:
            'Constructing functions from strings behaves like eval() and introduces arbitrary code-execution risks.',
          location: {
            file: filePath,
            line: loc.line,
            column: loc.column,
            endLine: endLoc.line,
            endColumn: endLoc.column,
          },
          remediationSuggestion: 'Use a static function or safe data-driven dispatch instead.',
        });
      }

      if (
        node.type === 'CallExpression' &&
        node.callee?.type === 'Identifier' &&
        (node.callee.value === 'setTimeout' || node.callee.value === 'setInterval') &&
        node.arguments?.[0]?.expression?.type === 'StringLiteral'
      ) {
        const loc = offsetToLineColumn(lineMap, node.span.start);
        const endLoc = offsetToLineColumn(lineMap, node.span.end);
        issues.push({
          id: randomUUID(),
          ruleId: 'SECURITY-002',
          category: 'security',
          severity: 'error',
          source: 'ast',
          message: `String passed to ${node.callee.value}() acts like eval()`,
          explanation:
            'Passing a string literal to setTimeout or setInterval triggers dynamic code evaluation.',
          location: {
            file: filePath,
            line: loc.line,
            column: loc.column,
            endLine: endLoc.line,
            endColumn: endLoc.column,
          },
          remediationSuggestion: `Pass a function callback to ${node.callee.value}() instead of a string.`,
        });
      }
    });

    return issues;
  },
};

/**
 * SECURITY-003: Detect DOM XSS sinks (dangerouslySetInnerHTML, innerHTML, outerHTML, document.write).
 */
const domXssSinkRule: SlopRule = {
  id: 'SECURITY-003',
  category: 'security',
  severity: 'warning',
  description: 'Detect unsafe HTML injection sinks (dangerouslySetInnerHTML, innerHTML)',

  check(ast: Module, _source: string, filePath: string, lineMap: LineMap): SlopIssue[] {
    const issues: SlopIssue[] = [];

    visitAst(ast, (node) => {
      if (
        node.type === 'JSXAttribute' &&
        node.name?.type === 'Identifier' &&
        node.name.value === 'dangerouslySetInnerHTML'
      ) {
        const loc = offsetToLineColumn(lineMap, node.span.start);
        const endLoc = offsetToLineColumn(lineMap, node.span.end);
        issues.push({
          id: randomUUID(),
          ruleId: 'SECURITY-003',
          category: 'security',
          severity: 'warning',
          source: 'ast',
          message: 'dangerouslySetInnerHTML usage detected',
          explanation:
            'Rendering raw HTML bypasses React escaping and exposes the application to Cross-Site Scripting (XSS) if input is not strictly sanitized.',
          location: {
            file: filePath,
            line: loc.line,
            column: loc.column,
            endLine: endLoc.line,
            endColumn: endLoc.column,
          },
          remediationSuggestion:
            'Render structured JSX instead, or sanitize HTML with DOMPurify before passing to dangerouslySetInnerHTML.',
        });
      }

      if (
        node.type === 'AssignmentExpression' &&
        node.left?.type === 'MemberExpression' &&
        node.left.property?.type === 'Identifier' &&
        (node.left.property.value === 'innerHTML' || node.left.property.value === 'outerHTML')
      ) {
        const loc = offsetToLineColumn(lineMap, node.span.start);
        const endLoc = offsetToLineColumn(lineMap, node.span.end);
        issues.push({
          id: randomUUID(),
          ruleId: 'SECURITY-003',
          category: 'security',
          severity: 'warning',
          source: 'ast',
          message: `Direct assignment to ${node.left.property.value}`,
          explanation:
            'Assigning raw strings to innerHTML/outerHTML introduces XSS risks when any part of the string comes from untrusted data.',
          location: {
            file: filePath,
            line: loc.line,
            column: loc.column,
            endLine: endLoc.line,
            endColumn: endLoc.column,
          },
          remediationSuggestion: 'Use textContent or sanitized DOM APIs instead.',
        });
      }
    });

    return issues;
  },
};

/**
 * SECURITY-004: Detect interpolated command execution & weak Math.random() in security/token functions.
 */
const injectionAndWeakRandomRule: SlopRule = {
  id: 'SECURITY-004',
  category: 'security',
  severity: 'error',
  description: 'Detect interpolated shell/SQL execution and weak Math.random() in token contexts',

  check(ast: Module, _source: string, filePath: string, lineMap: LineMap): SlopIssue[] {
    const issues: SlopIssue[] = [];
    const execNames = new Set(['exec', 'execSync', '$queryRawUnsafe', '$executeRawUnsafe']);

    visitAst(ast, (node, parent) => {
      // 1. Interpolated template literal in exec/execSync/$queryRawUnsafe
      if (node.type === 'CallExpression' && Array.isArray(node.arguments) && node.arguments.length > 0) {
        const calleeName =
          node.callee?.type === 'Identifier'
            ? node.callee.value
            : node.callee?.type === 'MemberExpression' && node.callee.property?.type === 'Identifier'
            ? node.callee.property.value
            : null;

        const firstArg = node.arguments[0]?.expression;
        if (
          calleeName &&
          execNames.has(calleeName) &&
          firstArg?.type === 'TemplateLiteral' &&
          Array.isArray(firstArg.expressions) &&
          firstArg.expressions.length > 0
        ) {
          const loc = offsetToLineColumn(lineMap, node.span.start);
          const endLoc = offsetToLineColumn(lineMap, node.span.end);
          issues.push({
            id: randomUUID(),
            ruleId: 'SECURITY-004',
            category: 'security',
            severity: 'error',
            source: 'ast',
            message: `Interpolated template literal passed to ${calleeName}()`,
            explanation:
              'Interpolating variables into shell commands or raw SQL queries creates command/SQL injection vulnerabilities.',
            location: {
              file: filePath,
              line: loc.line,
              column: loc.column,
              endLine: endLoc.line,
              endColumn: endLoc.column,
            },
            remediationSuggestion:
              calleeName.startsWith('exec')
                ? 'Use execFile/spawn with an argument array instead of shell string interpolation.'
                : 'Use parameterized queries instead of string interpolation.',
          });
        }
      }

      // 2. Math.random() inside token/secret/id/password variable assignment
      if (
        node.type === 'CallExpression' &&
        node.callee?.type === 'MemberExpression' &&
        node.callee.object?.type === 'Identifier' &&
        node.callee.object.value === 'Math' &&
        node.callee.property?.type === 'Identifier' &&
        node.callee.property.value === 'random'
      ) {
        const contextText =
          parent?.type === 'VariableDeclarator' && parent.id?.type === 'Identifier'
            ? parent.id.value
            : '';
        if (/(token|secret|password|auth|session|csrf|nonce|salt)/i.test(contextText)) {
          const loc = offsetToLineColumn(lineMap, node.span.start);
          const endLoc = offsetToLineColumn(lineMap, node.span.end);
          issues.push({
            id: randomUUID(),
            ruleId: 'SECURITY-004',
            category: 'security',
            severity: 'warning',
            source: 'ast',
            message: `Weak Math.random() used for security-sensitive "${contextText}"`,
            explanation:
              'Math.random() is not cryptographically secure and can be predicted by attackers.',
            location: {
              file: filePath,
              line: loc.line,
              column: loc.column,
              endLine: endLoc.line,
              endColumn: endLoc.column,
            },
            remediationSuggestion:
              'Use crypto.randomBytes() or crypto.randomUUID() instead of Math.random().',
          });
        }
      }
    });

    return issues;
  },
};

export const securityRules: SlopRule[] = [
  hardcodedSecretRule,
  unsafeEvalRule,
  domXssSinkRule,
  injectionAndWeakRandomRule,
];
