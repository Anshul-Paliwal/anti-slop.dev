"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  ShieldAlert,
  CheckCircle,
  GitPullRequest,
  ArrowUpRight,
  Clock,
  Check,
  RefreshCw,
} from "lucide-react";

interface ScanRecord {
  id: string;
  project: string;
  slopIndex: number;
  grade: string;
  status: "passed" | "warning" | "failed";
  totalFiles: number;
  durationMs: number;
  issueCount: number;
  newIssuesCount: number;
  fixableCount: number;
  architectureViolations: number;
  estimatedDebtHours: number;
  aiDebtScore: number;
  gatePassed: boolean;
  prNumber?: number;
  createdAt: string;
  isDemo?: boolean;
}

interface ScanDashboardData {
  summary: {
    globalHealthScore: number;
    avgSlopIndex: number;
    unresolvedSlop: number;
    totalFixable: number;
    totalDebtHours: number;
    avgAiDebtScore: number;
    gatePassRate: number;
    activeProjects: number;
    hasLiveUploads: boolean;
  };
  scans: ScanRecord[];
}

export default function DashboardOverview() {
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<ScanDashboardData | null>(null);

  const loadScans = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/scans", { cache: "no-store" });
      if (res.ok) {
        const json = (await res.json()) as ScanDashboardData;
        setData(json);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadScans();
  }, [loadScans]);

  const cliCommand =
    "npx antislop pr --base origin/main --upload http://localhost:3000";

  const handleCopy = () => {
    navigator.clipboard.writeText(cliCommand);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const summary = data?.summary ?? {
    globalHealthScore: 88,
    avgSlopIndex: 12,
    unresolvedSlop: 0,
    totalFixable: 0,
    totalDebtHours: 0,
    avgAiDebtScore: 0,
    gatePassRate: 100,
    activeProjects: 1,
    hasLiveUploads: false,
  };

  const scans = data?.scans ?? [];

  const metrics = [
    {
      label: "PR Gate Pass Rate",
      value: `${summary.gatePassRate}%`,
      badge: `Health ${summary.globalHealthScore}%`,
      icon: GitPullRequest,
      color: "text-terminal-green",
    },
    {
      label: "AI Debt Attribution",
      value: `${summary.avgAiDebtScore}/100`,
      badge: summary.hasLiveUploads ? "Live" : "Seed",
      icon: Activity,
      color: "text-[#ffbd2e]",
    },
    {
      label: "Maint. Impact Blocked",
      value: `${summary.totalDebtHours}h`,
      badge: `${summary.totalFixable} auto-fixable`,
      icon: Clock,
      color: "text-[#27c93f]",
    },
    {
      label: "Tracked Findings",
      value: String(summary.unresolvedSlop),
      badge: `${summary.activeProjects} project(s)`,
      icon: ShieldAlert,
      color: "text-white",
    },
  ];

  return (
    <div className="max-w-6xl mx-auto space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-heading font-bold text-white mb-2">
            Code Quality Infrastructure
          </h1>
          <p className="text-white/50 font-mono text-sm">
            {summary.hasLiveUploads
              ? "Live telemetry from uploaded AntiSlop PR gates and CI scans."
              : "Seed preview. Run `antislop pr --upload` to stream real PR gates and maintenance debt."}
          </p>
        </div>
        <button
          onClick={() => void loadScans()}
          className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-white/10 bg-[#0f0f13] text-xs font-mono text-white/80 hover:border-white/30 transition-colors"
        >
          <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
          Refresh
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {metrics.map((metric, i) => (
          <div
            key={i}
            className="bg-[#0f0f13] border border-white/10 rounded-xl p-5 shadow-lg relative overflow-hidden group hover:border-white/20 transition-colors"
          >
            <div className="absolute -right-4 -top-4 w-16 h-16 bg-white/5 rounded-full blur-xl group-hover:bg-white/10 transition-colors" />

            <div className="flex justify-between items-start mb-4 relative z-10">
              <div className="p-2 bg-white/5 rounded-lg">
                <metric.icon size={20} className={metric.color} />
              </div>
              <div className="text-xs font-mono px-2 py-1 rounded-full bg-white/5 text-white/60">
                {metric.badge}
              </div>
            </div>

            <div className="relative z-10">
              <div className="text-3xl font-bold text-white mb-1 font-mono tracking-tight">
                {metric.value}
              </div>
              <div className="text-sm text-white/50">{metric.label}</div>
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        <div className="lg:col-span-2 bg-[#0f0f13] border border-white/10 rounded-xl shadow-lg overflow-hidden flex flex-col">
          <div className="px-6 py-5 border-b border-white/10 flex justify-between items-center bg-[#111]">
            <h2 className="text-lg font-semibold text-white">PR Quality Gates & Scans</h2>
            <Link
              href="/docs/cli"
              className="text-xs font-mono text-terminal-green hover:underline flex items-center gap-1"
            >
              CLI Docs <ArrowUpRight size={14} />
            </Link>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-white/5 text-[10px] font-mono uppercase tracking-widest text-white/40">
                  <th className="px-6 py-4 font-normal">Scan / PR</th>
                  <th className="px-6 py-4 font-normal">Project</th>
                  <th className="px-6 py-4 font-normal">Debt Impact</th>
                  <th className="px-6 py-4 font-normal">Gate</th>
                  <th className="px-6 py-4 font-normal text-right">Issues</th>
                </tr>
              </thead>
              <tbody className="text-sm">
                {scans.map((scan) => (
                  <tr
                    key={scan.id}
                    className="border-b border-white/5 hover:bg-white/[0.02] transition-colors group"
                  >
                    <td className="px-6 py-4 font-mono text-white/70">
                      {scan.prNumber ? `PR #${scan.prNumber}` : scan.id}
                      <div className="text-[10px] text-white/30 mt-1">
                        Index {scan.slopIndex}/100 ({scan.grade}) · AI {scan.aiDebtScore ?? 0}%
                      </div>
                    </td>
                    <td className="px-6 py-4 font-medium text-white">{scan.project}</td>
                    <td className="px-6 py-4 font-mono text-white/80">
                      {scan.estimatedDebtHours ?? 0} hrs
                      <div className="text-[10px] text-white/30 mt-1">
                        Arch: {scan.architectureViolations ?? 0}
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-2">
                        {scan.gatePassed !== false ? (
                          <CheckCircle size={14} className="text-[#27c93f]" />
                        ) : (
                          <ShieldAlert size={14} className="text-[#ff5f56]" />
                        )}
                        <span className="font-mono text-xs text-white/80">
                          {scan.gatePassed !== false ? "PASSED" : "BLOCKED"}
                        </span>
                      </div>
                    </td>
                    <td className="px-6 py-4 text-right">
                      <span
                        className={`font-mono px-2.5 py-1 rounded-md text-xs ${
                          scan.issueCount === 0
                            ? "bg-[#27c93f]/10 text-[#27c93f]"
                            : scan.issueCount < 5
                            ? "bg-[#ffbd2e]/10 text-[#ffbd2e]"
                            : "bg-[#ff5f56]/10 text-[#ff5f56]"
                        }`}
                      >
                        {scan.issueCount}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="bg-[#0f0f13] border border-white/10 rounded-xl shadow-lg p-6 flex flex-col relative overflow-hidden">
          <div className="absolute -top-24 -right-24 w-48 h-48 bg-terminal-green/20 blur-3xl rounded-full pointer-events-none" />

          <h2 className="text-lg font-semibold text-white mb-2">GitHub PR Gate Setup</h2>
          <p className="text-sm text-white/60 mb-6">
            Enforce deterministic quality gates on AI-assisted PRs and stream maintenance debt telemetry.
          </p>

          <div className="bg-[#0a0a0a] border border-white/10 rounded-lg p-4 mb-6">
            <div className="text-[10px] font-mono text-white/30 uppercase tracking-widest mb-2">
              PR Gate Command
            </div>
            <div className="flex items-center justify-between gap-2 font-mono text-xs text-white/90 bg-[#111] px-3 py-2 rounded border border-white/5">
              <span className="truncate">{cliCommand}</span>
              <button
                onClick={handleCopy}
                className={`shrink-0 transition-colors flex items-center gap-1 ${
                  copied ? "text-[#27c93f]" : "text-terminal-green hover:text-white"
                }`}
              >
                {copied ? (
                  <>
                    <Check size={14} /> Copied!
                  </>
                ) : (
                  "Copy"
                )}
              </button>
            </div>
          </div>

          <div className="mt-auto">
            <Link
              href="/docs"
              className="w-full bg-white text-black hover:bg-white/90 font-mono font-bold text-sm py-3 rounded-lg transition-colors flex justify-center"
            >
              Read Documentation
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
