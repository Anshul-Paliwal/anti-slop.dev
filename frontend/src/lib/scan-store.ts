import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';

export interface StoredScanRecord {
  id: string;
  project: string;
  slopIndex: number;
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
  status: 'passed' | 'warning' | 'failed';
  totalFiles: number;
  durationMs: number;
  issueCount: number;
  newIssuesCount: number;
  errorCount: number;
  warningCount: number;
  infoCount: number;
  fixableCount: number;
  architectureViolations: number;
  estimatedDebtHours: number;
  annualMaintenanceHours: number;
  aiDebtScore: number;
  gatePassed: boolean;
  prNumber?: number;
  createdAt: string;
  isDemo?: boolean;
  topIssues?: Array<{
    ruleId: string;
    category: string;
    severity: string;
    file: string;
    line: number;
    message: string;
    introducedInDiff?: boolean;
  }>;
}

const STORE_FILE = path.join(os.tmpdir(), 'antislop-dashboard-scans.json');

const SEED_SCANS: StoredScanRecord[] = [
  {
    id: 'scan-seed-1',
    project: 'anti-slop.dev (seed)',
    slopIndex: 12,
    grade: 'B',
    status: 'passed',
    totalFiles: 38,
    durationMs: 145,
    issueCount: 2,
    newIssuesCount: 0,
    errorCount: 0,
    warningCount: 2,
    infoCount: 0,
    fixableCount: 1,
    architectureViolations: 0,
    estimatedDebtHours: 0.7,
    annualMaintenanceHours: 2.2,
    aiDebtScore: 18,
    gatePassed: true,
    createdAt: new Date(Date.now() - 10 * 60_000).toISOString(),
    isDemo: true,
    topIssues: [],
  },
];

export function readStoredScans(): StoredScanRecord[] {
  try {
    if (fs.existsSync(STORE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(STORE_FILE, 'utf-8'));
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }
  } catch {
    // Fallback to seed data if store is unreadable
  }
  return SEED_SCANS;
}

export function appendScanRecord(
  input: Omit<StoredScanRecord, 'id' | 'status' | 'createdAt'>
): StoredScanRecord {
  const existing = readStoredScans().filter((s) => !s.isDemo);
  const status: StoredScanRecord['status'] =
    !input.gatePassed || input.errorCount > 0 || input.slopIndex > 55
      ? 'failed'
      : input.issueCount > 0 || input.slopIndex > 15
      ? 'warning'
      : 'passed';

  const record: StoredScanRecord = {
    ...input,
    id: `scan-${randomUUID().slice(0, 8)}`,
    status,
    createdAt: new Date().toISOString(),
    isDemo: false,
  };

  const next = [record, ...existing].slice(0, 50);
  try {
    fs.writeFileSync(STORE_FILE, JSON.stringify(next, null, 2), 'utf-8');
  } catch {
    // Non-fatal in read-only environments
  }

  return record;
}
