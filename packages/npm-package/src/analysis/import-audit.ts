import type { Module } from '@swc/core';
import type { ExtractedImport, SlopIssue } from '@anti-slop/shared';
import fs from 'node:fs';
import path from 'node:path';
import { builtinModules } from 'node:module';
import { randomUUID } from 'node:crypto';
import { visitAst, offsetToLineColumn, type LineMap } from '../ast/visitor';

const NODE_BUILTINS = new Set<string>([
  ...builtinModules,
  ...builtinModules.map((m) => (m.startsWith('node:') ? m : `node:${m}`)),
]);

const RELATIVE_EXTENSIONS = [
  '',
  '.ts',
  '.tsx',
  '.mts',
  '.cts',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.json',
  '.css',
  '.scss',
  '/index.ts',
  '/index.tsx',
  '/index.js',
  '/index.jsx',
];

/**
 * Extract all static ES import and CommonJS require() specifiers from an AST.
 */
export function extractImportsFromAst(
  ast: Module,
  relativePath: string,
  absolutePath: string,
  lineMap: LineMap
): ExtractedImport[] {
  const imports: ExtractedImport[] = [];

  for (const item of ast.body) {
    if (item.type === 'ImportDeclaration' && item.source?.value) {
      const specifier = item.source.value;
      const loc = offsetToLineColumn(lineMap, item.source.span.start);
      const endLoc = offsetToLineColumn(lineMap, item.source.span.end);
      imports.push({
        specifier,
        file: relativePath,
        absoluteFilePath: absolutePath,
        line: loc.line,
        column: loc.column,
        endLine: endLoc.line,
        endColumn: endLoc.column,
        isRelative: specifier.startsWith('./') || specifier.startsWith('../') || specifier === '.',
      });
    }
  }

  visitAst(ast, (node) => {
    if (
      node.type === 'CallExpression' &&
      node.callee?.type === 'Identifier' &&
      node.callee.value === 'require' &&
      node.arguments?.[0]?.expression?.type === 'StringLiteral'
    ) {
      const specifier: string = node.arguments[0].expression.value;
      const loc = offsetToLineColumn(lineMap, node.span.start);
      const endLoc = offsetToLineColumn(lineMap, node.span.end);
      imports.push({
        specifier,
        file: relativePath,
        absoluteFilePath: absolutePath,
        line: loc.line,
        column: loc.column,
        endLine: endLoc.line,
        endColumn: endLoc.column,
        isRelative: specifier.startsWith('./') || specifier.startsWith('../') || specifier === '.',
      });
    }
  });

  return imports;
}

function getPackageName(specifier: string): string {
  if (specifier.startsWith('@')) {
    const parts = specifier.split('/');
    return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : specifier;
  }
  return specifier.split('/')[0];
}

function collectDeclaredPackagesAndAliases(startDir: string): {
  packages: Set<string>;
  aliasPrefixes: string[];
  hasPackageJson: boolean;
} {
  const packages = new Set<string>();
  const aliasPrefixes: string[] = [];
  let hasPackageJson = false;
  let current = startDir;

  for (let depth = 0; depth < 8; depth++) {
    const pkgPath = path.join(current, 'package.json');
    if (fs.existsSync(pkgPath)) {
      hasPackageJson = true;
      try {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
        for (const section of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
          if (pkg[section] && typeof pkg[section] === 'object') {
            for (const dep of Object.keys(pkg[section])) {
              packages.add(dep);
            }
          }
        }
      } catch {
        // Ignore malformed package.json
      }
    }

    const tsconfigPath = path.join(current, 'tsconfig.json');
    if (fs.existsSync(tsconfigPath)) {
      try {
        const raw = fs.readFileSync(tsconfigPath, 'utf-8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
        const tsconfig = JSON.parse(raw);
        const paths = tsconfig?.compilerOptions?.paths;
        if (paths && typeof paths === 'object') {
          for (const key of Object.keys(paths)) {
            aliasPrefixes.push(key.replace(/\*$/, ''));
          }
        }
      } catch {
        // Ignore JSONC parse edge cases
      }
    }

    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }

  return { packages, aliasPrefixes, hasPackageJson };
}

function relativeImportExists(fromFile: string, specifier: string): boolean {
  const dir = path.dirname(fromFile);
  // Also strip .js/.mjs/.cjs extension if TypeScript ESM points to .ts/.tsx source
  const normalizedSpec = specifier.replace(/\.(js|mjs|cjs)$/, '');
  const candidates = [specifier, normalizedSpec];

  for (const base of candidates) {
    const resolvedBase = path.resolve(dir, base);
    for (const ext of RELATIVE_EXTENSIONS) {
      const candidatePath = `${resolvedBase}${ext}`;
      if (fs.existsSync(candidatePath) && fs.statSync(candidatePath).isFile()) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Audit extracted imports for broken relative paths and undeclared/hallucinated npm packages.
 */
export function auditImports(imports: ExtractedImport[]): SlopIssue[] {
  const issues: SlopIssue[] = [];
  const contextCache = new Map<string, ReturnType<typeof collectDeclaredPackagesAndAliases>>();

  for (const imp of imports) {
    if (imp.isRelative) {
      if (!relativeImportExists(imp.absoluteFilePath, imp.specifier)) {
        issues.push({
          id: randomUUID(),
          ruleId: 'ARTIFACT-004',
          category: 'artifact',
          severity: 'error',
          source: 'cross-file',
          message: `Broken or hallucinated relative import "${imp.specifier}"`,
          explanation:
            'The imported local module does not exist on disk. AI code generation frequently invents plausible helper paths that were never created.',
          location: {
            file: imp.file,
            line: imp.line,
            column: imp.column,
            endLine: imp.endLine,
            endColumn: imp.endColumn,
          },
          remediationSuggestion: `Create "${imp.specifier}" or fix the import path.`,
        });
      }
      continue;
    }

    // Ignore URLs, node built-ins, virtual modules, and vscode host API
    if (
      NODE_BUILTINS.has(imp.specifier) ||
      imp.specifier === 'vscode' ||
      imp.specifier.startsWith('http://') ||
      imp.specifier.startsWith('https://') ||
      imp.specifier.startsWith('virtual:')
    ) {
      continue;
    }

    const dir = path.dirname(imp.absoluteFilePath);
    let ctx = contextCache.get(dir);
    if (!ctx) {
      ctx = collectDeclaredPackagesAndAliases(dir);
      contextCache.set(dir, ctx);
    }

    if (!ctx.hasPackageJson) continue;

    if (ctx.aliasPrefixes.some((prefix) => imp.specifier.startsWith(prefix))) {
      continue;
    }

    const pkgName = getPackageName(imp.specifier);
    if (!ctx.packages.has(pkgName)) {
      issues.push({
        id: randomUUID(),
        ruleId: 'ARTIFACT-004',
        category: 'artifact',
        severity: 'error',
        source: 'cross-file',
        message: `Undeclared or hallucinated package import "${pkgName}"`,
        explanation:
          'This package is not listed in package.json dependencies. AI models frequently hallucinate plausible npm package names or forget to install them.',
        location: {
          file: imp.file,
          line: imp.line,
          column: imp.column,
          endLine: imp.endLine,
          endColumn: imp.endColumn,
        },
        remediationSuggestion: `Install "${pkgName}" in package.json or replace the import with an existing dependency.`,
      });
    }
  }

  return issues;
}
