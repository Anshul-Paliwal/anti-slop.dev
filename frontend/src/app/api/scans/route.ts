import { NextResponse } from 'next/server';
import { appendScanRecord, readStoredScans } from '@/lib/scan-store';

export async function GET() {
  const scans = readStoredScans();
  const avgSlopIndex =
    scans.length > 0
      ? Math.round(scans.reduce((sum, s) => sum + s.slopIndex, 0) / scans.length)
      : 0;
  const globalHealthScore = Math.max(0, 100 - avgSlopIndex);
  const unresolvedSlop = scans.reduce((sum, s) => sum + s.issueCount, 0);
  const totalFixable = scans.reduce((sum, s) => sum + s.fixableCount, 0);
  const totalDebtHours = Number(
    scans.reduce((sum, s) => sum + (s.estimatedDebtHours ?? 0), 0).toFixed(1)
  );
  const avgAiDebtScore =
    scans.length > 0
      ? Math.round(scans.reduce((sum, s) => sum + (s.aiDebtScore ?? 0), 0) / scans.length)
      : 0;
  const gatePassRate =
    scans.length > 0
      ? Math.round((scans.filter((s) => s.gatePassed !== false).length / scans.length) * 100)
      : 100;
  const activeProjects = new Set(scans.map((s) => s.project)).size;

  return NextResponse.json({
    summary: {
      globalHealthScore,
      avgSlopIndex,
      unresolvedSlop,
      totalFixable,
      totalDebtHours,
      avgAiDebtScore,
      gatePassRate,
      activeProjects,
      hasLiveUploads: scans.some((s) => !s.isDemo),
    },
    scans,
  });
}

export async function POST(request: Request) {
  try {
    const body = await request.json();

    if (!body || typeof body.project !== 'string' || typeof body.slopIndex !== 'number') {
      return NextResponse.json(
        { error: 'Invalid scan payload. Required: project (string), slopIndex (number).' },
        { status: 400 }
      );
    }

    const record = appendScanRecord({
      project: body.project,
      slopIndex: Math.max(0, Math.min(100, Math.round(body.slopIndex))),
      grade: body.grade || 'A',
      totalFiles: Number(body.totalFiles) || 0,
      durationMs: Number(body.durationMs) || 0,
      issueCount: Number(body.issueCount) || 0,
      newIssuesCount: Number(body.newIssuesCount) || 0,
      errorCount: Number(body.errorCount) || 0,
      warningCount: Number(body.warningCount) || 0,
      infoCount: Number(body.infoCount) || 0,
      fixableCount: Number(body.fixableCount) || 0,
      architectureViolations: Number(body.architectureViolations) || 0,
      estimatedDebtHours: Number(body.estimatedDebtHours) || 0,
      annualMaintenanceHours: Number(body.annualMaintenanceHours) || 0,
      aiDebtScore: Number(body.aiDebtScore) || 0,
      gatePassed: body.gatePassed !== false,
      prNumber: typeof body.prNumber === 'number' ? body.prNumber : undefined,
      topIssues: Array.isArray(body.topIssues) ? body.topIssues.slice(0, 25) : [],
    });

    return NextResponse.json(record, { status: 201 });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to store scan';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
