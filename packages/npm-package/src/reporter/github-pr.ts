import type {
  AiDebtAttribution,
  CodebaseMetrics,
  MaintenanceImpact,
  QualityGateResult,
  SlopIssue,
  SlopScoreBreakdown,
} from '@anti-slop/shared';

export const PR_COMMENT_MARKER = '<!-- antislop-pr-report -->';

export interface PrCommentInput {
  score: SlopScoreBreakdown;
  metrics: CodebaseMetrics;
  issues: SlopIssue[];
  aiAttribution: AiDebtAttribution;
  maintenanceImpact: MaintenanceImpact;
  gateResult: QualityGateResult;
  totalFiles: number;
  durationMs: number;
  diffScoped: boolean;
}

/**
 * Generate a rich GitHub PR Markdown report with Quality Gate status,
 * AI debt attribution, and quantified maintenance impact.
 */
export function generateGithubPrComment(input: PrCommentInput): string {
  const {
    score,
    metrics,
    issues,
    aiAttribution,
    maintenanceImpact,
    gateResult,
    totalFiles,
    durationMs,
    diffScoped,
  } = input;

  const badge = gateResult.passed ? '✅ **QUALITY GATE PASSED**' : '🚫 **QUALITY GATE BLOCKED**';
  const newIssues = diffScoped ? issues.filter((i) => i.introducedInDiff) : issues;
  const fixableNew = newIssues.filter((i) => Boolean(i.fix)).length;

  const lines: string[] = [];
  lines.push(PR_COMMENT_MARKER);
  lines.push(`## ${badge} — AntiSlop Code Quality Infrastructure`);
  lines.push('');
  lines.push(
    `> Scanned **${totalFiles}** files in **${durationMs}ms** · **Slop Index:** \`${score.slopIndex}/100\` (Grade **${score.grade}**) · **Risk:** \`${maintenanceImpact.riskLevel.toUpperCase()}\``
  );
  lines.push('');

  lines.push('### Maintenance Impact & AI Debt Attribution');
  lines.push('');
  lines.push('| Metric | Value |');
  lines.push('| --- | --- |');
  lines.push(`| New Issues Introduced in Diff | **${maintenanceImpact.newIssuesCount}** (${maintenanceImpact.preExistingIssuesCount} pre-existing) |`);
  lines.push(`| Estimated Remediation Effort | **${maintenanceImpact.estimatedDebtHours} hrs** |`);
  lines.push(`| Projected Annual Maintenance Burden | **${maintenanceImpact.annualMaintenanceHours} hrs/yr** |`);
  lines.push(`| AI Debt Signature Score | **${aiAttribution.aiDebtScore}/100** |`);
  lines.push(`| Deterministic Auto-Fixable | **${fixableNew}** (${metrics.fixableIssueCount} total in repo) |`);
  lines.push('');

  if (aiAttribution.aiAttributedCommits.length > 0) {
    lines.push('**AI-Attributed Commits Detected in Range:**');
    for (const c of aiAttribution.aiAttributedCommits.slice(0, 5)) {
      lines.push(`- \`${c.sha}\` **${c.agent}** — ${c.subject}`);
    }
    lines.push('');
  }

  lines.push('### CI/CD Quality Gate Checks');
  lines.push('');
  lines.push('| Check | Status | Actual | Threshold |');
  lines.push('| --- | --- | ---: | ---: |');
  for (const check of gateResult.checks) {
    lines.push(
      `| ${check.name} | ${check.passed ? '✅ Pass' : '❌ Fail'} | \`${check.actual}\` | \`${check.threshold}\` |`
    );
  }
  lines.push('');

  if (newIssues.length > 0) {
    lines.push(`### ${diffScoped ? 'New Findings in This PR' : 'Top Findings'} (${newIssues.length})`);
    lines.push('');
    lines.push('| Severity | Rule | Location | Message | Fixable |');
    lines.push('| --- | --- | --- | --- | --- |');
    for (const issue of newIssues.slice(0, 25)) {
      const sev = issue.severity === 'error' ? '🔴 error' : issue.severity === 'warning' ? '🟡 warn' : '🔵 info';
      const safeMsg = issue.message.replace(/\|/g, '\\|');
      lines.push(
        `| ${sev} | \`${issue.ruleId}\` | \`${issue.location.file}:${issue.location.line}\` | ${safeMsg} | ${issue.fix ? '⚡ `--fix`' : '—'} |`
      );
    }
    if (newIssues.length > 25) {
      lines.push('');
      lines.push(`*…and ${newIssues.length - 25} more finding(s).*`);
    }
    lines.push('');
  } else {
    lines.push('✨ **Zero new slop, security, or architecture issues introduced by this PR.**');
    lines.push('');
  }

  if (fixableNew > 0) {
    lines.push(`💡 Run \`npx antislop scan . --fix --verify\` to resolve ${fixableNew} deterministic issue(s) locally with zero AI calls.`);
  }

  return lines.join('\n');
}

export interface UpsertPrCommentOptions {
  repo: string;
  prNumber: number;
  token: string;
  body: string;
  apiBaseUrl?: string;
}

/**
 * Create or update a sticky AntiSlop report comment on a GitHub Pull Request.
 */
export async function upsertGithubPrComment(
  opts: UpsertPrCommentOptions
): Promise<{ ok: boolean; commentUrl?: string; action?: 'created' | 'updated'; error?: string }> {
  const apiBase = (opts.apiBaseUrl || 'https://api.github.com').replace(/\/$/, '');
  const headers = {
    Authorization: `Bearer ${opts.token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'Content-Type': 'application/json',
    'User-Agent': 'antislop-cli',
  };

  const listUrl = `${apiBase}/repos/${opts.repo}/issues/${opts.prNumber}/comments?per_page=100`;
  const listRes = await fetch(listUrl, { headers });
  if (!listRes.ok) {
    return {
      ok: false,
      error: `Failed to list PR comments (HTTP ${listRes.status}): ${await listRes.text()}`,
    };
  }

  const comments = (await listRes.json()) as Array<{ id: number; body?: string; html_url?: string }>;
  const existing = comments.find((c) => c.body?.includes(PR_COMMENT_MARKER));

  if (existing) {
    const patchUrl = `${apiBase}/repos/${opts.repo}/issues/comments/${existing.id}`;
    const patchRes = await fetch(patchUrl, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ body: opts.body }),
    });
    if (!patchRes.ok) {
      return {
        ok: false,
        error: `Failed to update PR comment (HTTP ${patchRes.status}): ${await patchRes.text()}`,
      };
    }
    const updated = (await patchRes.json()) as { html_url?: string };
    return { ok: true, action: 'updated', commentUrl: updated.html_url };
  }

  const createRes = await fetch(
    `${apiBase}/repos/${opts.repo}/issues/${opts.prNumber}/comments`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({ body: opts.body }),
    }
  );
  if (!createRes.ok) {
    return {
      ok: false,
      error: `Failed to create PR comment (HTTP ${createRes.status}): ${await createRes.text()}`,
    };
  }
  const created = (await createRes.json()) as { html_url?: string };
  return { ok: true, action: 'created', commentUrl: created.html_url };
}
