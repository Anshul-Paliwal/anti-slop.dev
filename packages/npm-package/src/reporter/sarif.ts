import fs from 'node:fs';
import path from 'node:path';
import type { SlopIssue } from '@anti-slop/shared';
import { ruleRegistry } from '../rules/index';

function mapSeverityToSarifLevel(severity: SlopIssue['severity']): 'error' | 'warning' | 'note' {
  switch (severity) {
    case 'error':
      return 'error';
    case 'warning':
      return 'warning';
    default:
      return 'note';
  }
}

/**
 * Generate a SARIF v2.1.0 report compatible with GitHub Code Scanning PR annotations.
 */
export function generateSarifReport(issues: SlopIssue[]): string {
  const rulesMap = new Map<string, { id: string; shortDescription: string; category: string }>();

  for (const r of ruleRegistry) {
    rulesMap.set(r.id, {
      id: r.id,
      shortDescription: r.description,
      category: r.category,
    });
  }

  for (const issue of issues) {
    if (!rulesMap.has(issue.ruleId)) {
      rulesMap.set(issue.ruleId, {
        id: issue.ruleId,
        shortDescription: issue.message,
        category: issue.category,
      });
    }
  }

  const sarif = {
    $schema:
      'https://raw.githubusercontent.com/oasis-tcs/sarif-spec/master/Schemata/sarif-schema-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: {
          driver: {
            name: 'AntiSlop',
            version: '0.2.0',
            informationUri: 'https://anti-slop.dev',
            rules: Array.from(rulesMap.values()).map((r) => ({
              id: r.id,
              shortDescription: { text: r.shortDescription },
              properties: { category: r.category },
            })),
          },
        },
        results: issues.map((issue) => ({
          ruleId: issue.ruleId,
          level: mapSeverityToSarifLevel(issue.severity),
          message: {
            text: issue.remediationSuggestion
              ? `${issue.message} (${issue.remediationSuggestion})`
              : issue.message,
          },
          locations: [
            {
              physicalLocation: {
                artifactLocation: {
                  uri: issue.location.file.replace(/\\/g, '/'),
                },
                region: {
                  startLine: Math.max(1, issue.location.line),
                  startColumn: Math.max(1, issue.location.column),
                  ...(issue.location.endLine
                    ? { endLine: Math.max(1, issue.location.endLine) }
                    : {}),
                  ...(issue.location.endColumn
                    ? { endColumn: Math.max(1, issue.location.endColumn) }
                    : {}),
                },
              },
            },
          ],
        })),
      },
    ],
  };

  return JSON.stringify(sarif, null, 2);
}

export function writeSarifReport(
  issues: SlopIssue[],
  outputPath: string = 'antislop.sarif'
): string {
  const resolvedPath = path.resolve(process.cwd(), outputPath);
  const dir = path.dirname(resolvedPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  fs.writeFileSync(resolvedPath, generateSarifReport(issues), 'utf-8');
  return resolvedPath;
}
