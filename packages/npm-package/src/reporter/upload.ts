import type { CodebaseMetrics, SlopScoreBreakdown } from '@anti-slop/shared';

export interface UploadScanPayload {
  project: string;
  slopIndex: number;
  grade: SlopScoreBreakdown['grade'];
  totalFiles: number;
  durationMs: number;
  issueCount: number;
  newIssuesCount?: number;
  errorCount: number;
  warningCount: number;
  infoCount: number;
  fixableCount: number;
  architectureViolations?: number;
  estimatedDebtHours?: number;
  annualMaintenanceHours?: number;
  aiDebtScore?: number;
  gatePassed?: boolean;
  prNumber?: number;
  metrics: CodebaseMetrics;
  penalties: SlopScoreBreakdown['penalties'];
  topIssues: Array<{
    ruleId: string;
    category: string;
    severity: string;
    file: string;
    line: number;
    message: string;
    introducedInDiff?: boolean;
  }>;
}

/**
 * Upload a scan summary to the AntiSlop dashboard API endpoint.
 */
export async function uploadScanReport(
  uploadUrl: string,
  payload: UploadScanPayload,
  apiToken?: string
): Promise<{ ok: boolean; status: number; scanId?: string; error?: string }> {
  const endpoint = uploadUrl.endsWith('/api/scans')
    ? uploadUrl
    : `${uploadUrl.replace(/\/$/, '')}/api/scans`;

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(apiToken ? { Authorization: `Bearer ${apiToken}` } : {}),
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    return {
      ok: false,
      status: response.status,
      error: text || `HTTP ${response.status}`,
    };
  }

  const data = (await response.json().catch(() => ({}))) as { id?: string };
  return {
    ok: true,
    status: response.status,
    scanId: data.id,
  };
}
