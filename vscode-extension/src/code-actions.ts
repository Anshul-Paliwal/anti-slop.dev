import * as vscode from 'vscode';
import type { LocalSlopIssue } from './local-rules';

/**
 * Provides zero-cost deterministic Quick Fixes in VS Code from AST TextEdits.
 */
export class AntiSlopCodeActionProvider implements vscode.CodeActionProvider {
  public static readonly providedCodeActionKinds = [
    vscode.CodeActionKind.QuickFix,
  ];

  constructor(
    private readonly getIssuesForUri: (uri: vscode.Uri) => LocalSlopIssue[]
  ) {}

  provideCodeActions(
    document: vscode.TextDocument,
    range: vscode.Range | vscode.Selection
  ): vscode.CodeAction[] {
    const issues = this.getIssuesForUri(document.uri);
    const fixableIssues = issues.filter((i) => Boolean(i.fix));
    if (fixableIssues.length === 0) return [];

    const actions: vscode.CodeAction[] = [];

    for (const issue of fixableIssues) {
      const startPos = new vscode.Position(
        Math.max(0, issue.line - 1),
        Math.max(0, issue.column - 1)
      );
      const endPos = new vscode.Position(
        Math.max(0, (issue.endLine ?? issue.line) - 1),
        Math.max(0, (issue.endColumn ?? issue.column) - 1)
      );
      const issueRange = new vscode.Range(startPos, endPos);

      if (!issueRange.intersection(range)) continue;

      const fix = issue.fix!;
      const action = new vscode.CodeAction(
        `Anti-Slop: ${fix.title || issue.remediationSuggestion}`,
        vscode.CodeActionKind.QuickFix
      );
      action.isPreferred = true;

      const edit = new vscode.WorkspaceEdit();
      edit.replace(
        document.uri,
        new vscode.Range(
          document.positionAt(fix.start),
          document.positionAt(fix.end)
        ),
        fix.replacement
      );
      action.edit = edit;
      actions.push(action);
    }

    if (fixableIssues.length > 1) {
      const fixAll = new vscode.CodeAction(
        `Anti-Slop: Fix all ${fixableIssues.length} deterministic issues in file (0 AI calls)`,
        vscode.CodeActionKind.QuickFix
      );
      fixAll.command = {
        command: 'anti-slop.fixDeterministic',
        title: 'Fix all deterministic issues',
      };
      actions.push(fixAll);
    }

    return actions;
  }
}
