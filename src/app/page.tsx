"use client";

import React, { useEffect, useState, Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Landmark,
  Wallet,
  Scale,
  HeartHandshake,
  AlertTriangle,
  ArrowUpRight,
  ScanLine,
  Briefcase,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  Code2,
  Receipt,
  TrendingUp,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { MonthlyLineChart } from "@/components/MonthlyLineChart";
import { formatFiscalMonth, formatPKR } from "@/lib/money";

interface DashboardData {
  fiscalYear: string;
  summary: {
    fiscalMonth: string;
    isLocked: boolean;
    bankOpening: number;
    cashOpening: number;
    bankCredits: number;
    cashReceipts: number;
    bankClosing: number;
    cashClosing: number;
    totalBalance: number;
    totalContract: number;
    totalSoftware: number;
    totalOther: number;
    totalExpenses: number;
    donationPayable: number;
    donationAccrued: number;
    anomaliesCount: number;
    reviewCount: number;
    missingSlaCustomers: Array<{ id: number; name: string; expectedRate: number }>;
  };
  salaryExpenses: number;
  officeExpenses: number;
  sdActiveCount: number;
  sdOutstanding: number;
  recentBatches: Array<{
    id: number;
    fiscalMonth: string;
    sourceType: string;
    fileName: string;
    mathVerified: boolean;
    mathSummary: string | null;
    createdAt: string;
  }>;
  monthlyTrend: Array<{
    month: string;
    sla: number;
    software: number;
    other: number;
    expenses: number;
    total: number;
  }>;
}

function DashboardContent() {
  const params = useSearchParams();
  // Default to "ALL" (Full FY overall totals) unless a specific month is chosen
  const [fiscalYear, setFiscalYear] = useState(params.get("fy") || "26-27");
  const [month, setMonth] = useState(params.get("month") || "ALL");
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  const isAll = month === "ALL";
  const linkMonth = isAll ? (fiscalYear === "26-27" ? "2026-10" : `20${fiscalYear.slice(0, 2)}-07`) : month;

  // PowerBI-style cross-filter: clicking the already-selected month clears back to Full FY totals!
  function handleToggleMonth(m: string) {
    setMonth((prev) => (prev === m ? "ALL" : m));
  }

  useEffect(() => {
    setLoading(true);
    fetch(`/api/dashboard?month=${month}&fy=${fiscalYear}`)
      .then((r) => r.json())
      .then((d) => setData(d))
      .finally(() => setLoading(false));
  }, [month, fiscalYear]);

  const s = data?.summary;
  const maxTrend = Math.max(
    1,
    ...(data?.monthlyTrend.flatMap((t) => [t.total, t.expenses]) || [1])
  );
  const totalRevenue = s ? s.totalContract + s.totalSoftware + s.totalOther : 0;
  const netSurplus = s ? totalRevenue - s.totalExpenses : 0;

  return (
    <AppShell
      month={month}
      onMonthChange={setMonth}
      fiscalYear={fiscalYear}
      onFiscalYearChange={(fy) => {
        setFiscalYear(fy);
        setMonth("ALL");
      }}
      allowAllFy
      title={
        isAll
          ? `Executive Overview — Full FY ${data?.fiscalYear || "26-27"}`
          : `Executive Overview — ${formatFiscalMonth(month)}`
      }
      subtitle={
        isAll
          ? "Overall FY 26–27 Totals • Click any month in the charts below to drill down"
          : `Filtered to ${formatFiscalMonth(month)} • Click ${formatFiscalMonth(month)} again to return to Full FY totals`
      }
      actions={
        <div className="flex items-center gap-2">
          {!isAll && (
            <button
              onClick={() => setMonth("ALL")}
              className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition-all cursor-pointer"
            >
              Show Full FY
            </button>
          )}
          <Link
            href={`/reconcile?month=${linkMonth}`}
            className="flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-xs transition-all"
          >
            <ScanLine className="w-3.5 h-3.5" />
            Upload WhatsApp Photos
          </Link>
        </div>
      }
    >
      {loading || !s ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-3.5">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-20 rounded-2xl bg-white ring-1 ring-slate-200/70 animate-pulse" />
          ))}
        </div>
      ) : (
        <div className="space-y-4">
          {/* Compact Top 5 KPI Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-3.5">
            <KpiCard
              label={isAll ? "FY Bank Balance" : "Bank Closing"}
              value={`Rs. ${formatPKR(s.bankClosing)}`}
              sub={isAll ? `In: ${formatPKR(s.bankCredits)}` : `Opening: ${formatPKR(s.bankOpening)}`}
              icon={Landmark}
              tone="indigo"
            />
            <KpiCard
              label={isAll ? "FY Cash Balance" : "Closing Cash"}
              value={`Rs. ${formatPKR(s.cashClosing)}`}
              sub={isAll ? `Receipts: ${formatPKR(s.cashReceipts)}` : `Opening: ${formatPKR(s.cashOpening)}`}
              icon={Wallet}
              tone="emerald"
            />
            <KpiCard
              label={isAll ? "FY Total Balance" : "Total Balance"}
              value={`Rs. ${formatPKR(s.totalBalance)}`}
              sub={isAll ? "Combined Bank + Cash" : s.isLocked ? "Month Locked" : "Open for Audit"}
              icon={Scale}
              tone="slate"
            />
            <KpiCard
              label="Donation Payable"
              value={`Rs. ${formatPKR(s.donationPayable)}`}
              sub={`+${formatPKR(s.donationAccrued)} (10% SW)`}
              icon={HeartHandshake}
              tone="violet"
            />
            <Link href={`/reconcile?month=${linkMonth}`} className="block">
              <KpiCard
                label="Audit Flags"
                value={`${s.anomaliesCount + s.reviewCount}`}
                sub={`${s.anomaliesCount} Anomalies • ${s.reviewCount} Review`}
                icon={AlertTriangle}
                tone={s.anomaliesCount > 0 ? "rose" : "emerald"}
              />
            </Link>
          </div>

          {/* Compact P&L Strip: SLA, Software, Expenses & Net Surplus */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
            <Link
              href={`/matrix?month=${linkMonth}`}
              className="bg-white rounded-2xl ring-1 ring-slate-200/80 shadow-2xs px-4 py-3 flex items-center justify-between hover:ring-indigo-200 transition-all"
            >
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  {isAll ? "Total FY SLA / Contracts" : "SLA / Contracts"}
                </div>
                <div className="mt-0.5 text-base font-bold text-slate-900 tabular-nums">
                  Rs. {formatPKR(s.totalContract)}
                </div>
                <div className="text-[11px] text-slate-500 tabular-nums">
                  {s.totalOther > 0 ? `+ Rs. ${formatPKR(s.totalOther)} Visits/Other` : "Recurring Monthly SLA"}
                </div>
              </div>
              <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                <FileSpreadsheet className="w-4 h-4" />
              </div>
            </Link>

            <Link
              href={`/ledgers?month=${linkMonth}`}
              className="bg-white rounded-2xl ring-1 ring-slate-200/80 shadow-2xs px-4 py-3 flex items-center justify-between hover:ring-emerald-200 transition-all"
            >
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  {isAll ? "Total FY Software" : "Software Payments"}
                </div>
                <div className="mt-0.5 text-base font-bold text-emerald-700 tabular-nums">
                  Rs. {formatPKR(s.totalSoftware)}
                </div>
                <div className="text-[11px] text-slate-500 tabular-nums">
                  10% Donation: Rs. {formatPKR(s.donationAccrued)}
                </div>
              </div>
              <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                <Code2 className="w-4 h-4" />
              </div>
            </Link>

            <Link
              href={`/closing?month=${linkMonth}`}
              className="bg-white rounded-2xl ring-1 ring-slate-200/80 shadow-2xs px-4 py-3 flex items-center justify-between hover:ring-rose-200 transition-all"
            >
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  {isAll ? "Total FY Expenses" : "Monthly Expenses"}
                </div>
                <div className="mt-0.5 text-base font-bold text-rose-600 tabular-nums">
                  Rs. {formatPKR(s.totalExpenses)}
                </div>
                <div className="text-[11px] text-slate-500 tabular-nums">
                  Sal: {formatPKR(data.salaryExpenses)} • Off: {formatPKR(data.officeExpenses)}
                </div>
              </div>
              <div className="w-8 h-8 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                <Receipt className="w-4 h-4" />
              </div>
            </Link>

            <Link
              href={`/closing?month=${linkMonth}`}
              className="bg-white rounded-2xl ring-1 ring-slate-200/80 shadow-2xs px-4 py-3 flex items-center justify-between hover:ring-slate-300 transition-all"
            >
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  {isAll ? "Net FY Surplus" : "Net Monthly Surplus"}
                </div>
                <div
                  className={`mt-0.5 text-base font-bold tabular-nums ${
                    netSurplus >= 0 ? "text-slate-900" : "text-rose-600"
                  }`}
                >
                  {netSurplus >= 0 ? "+" : ""}Rs. {formatPKR(netSurplus)}
                </div>
                <div className="text-[11px] text-slate-500 tabular-nums">
                  Total In: Rs. {formatPKR(totalRevenue)}
                </div>
              </div>
              <div
                className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                  netSurplus >= 0 ? "bg-slate-100 text-slate-700" : "bg-rose-50 text-rose-600"
                }`}
              >
                <TrendingUp className="w-4 h-4" />
              </div>
            </Link>
          </div>

          {/* Main 2-Column Section */}
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
            {/* FY Revenue vs Expenses Trend */}
            <div className="xl:col-span-2 bg-white rounded-2xl ring-1 ring-slate-200/80 shadow-2xs p-6">
              <div className="flex items-center justify-between mb-6">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    FY {data.fiscalYear} Monthly Revenue vs. Expenses
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    SLA Contracts, Software Payments & Monthly Expenses (Jul – Jun)
                  </p>
                </div>
                <div className="flex items-center gap-4 text-[11px] font-medium text-slate-500">
                  <span className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-indigo-500" /> SLA
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-emerald-400" /> Software
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-rose-400" /> Expenses
                  </span>
                </div>
              </div>

              <div className="h-52 flex items-end gap-2 pt-4">
                {data.monthlyTrend.map((t) => {
                  const slaPct = Math.round((t.sla / maxTrend) * 100);
                  const swPct = Math.round((t.software / maxTrend) * 100);
                  const expPct = Math.round((t.expenses / maxTrend) * 100);
                  const isSelected = t.month === month;
                  return (
                    <button
                      key={t.month}
                      onClick={() => handleToggleMonth(t.month)}
                      className="flex-1 flex flex-col items-center gap-2 group cursor-pointer"
                      title={`${formatFiscalMonth(t.month)} — SLA: ${formatPKR(t.sla)} | SW: ${formatPKR(t.software)} | Exp: ${formatPKR(t.expenses)}`}
                    >
                      <div
                        className={`w-full h-40 bg-slate-50 rounded-xl flex items-end gap-1 p-1.5 ring-1 ring-inset transition-all ${
                          isSelected
                            ? "ring-indigo-300 bg-indigo-50/30"
                            : "ring-slate-100 group-hover:ring-indigo-200"
                        }`}
                      >
                        {/* Revenue stacked bar (SLA + Software) */}
                        <div className="flex-1 h-full flex flex-col justify-end">
                          {swPct > 0 && (
                            <div
                              style={{ height: `${Math.max(4, swPct)}%` }}
                              className="w-full bg-emerald-400 rounded-t-sm transition-all"
                            />
                          )}
                          {slaPct > 0 && (
                            <div
                              style={{ height: `${Math.max(4, slaPct)}%` }}
                              className={`w-full rounded-b-sm transition-all ${
                                isSelected ? "bg-indigo-600" : "bg-indigo-400/90"
                              }`}
                            />
                          )}
                        </div>
                        {/* Expenses bar */}
                        <div className="w-2.5 sm:w-3 h-full flex flex-col justify-end">
                          {expPct > 0 && (
                            <div
                              style={{ height: `${Math.max(4, expPct)}%` }}
                              className="w-full bg-rose-400/85 rounded-sm transition-all"
                            />
                          )}
                        </div>
                      </div>
                      <span
                        className={`text-[10px] font-semibold ${
                          isSelected ? "text-indigo-700" : "text-slate-400"
                        }`}
                      >
                        {formatFiscalMonth(t.month).split(",")[0]}
                      </span>
                    </button>
                  );
                })}
              </div>

              <MonthlyLineChart
                data={data.monthlyTrend}
                selectedMonth={month}
                onSelectMonth={handleToggleMonth}
              />
            </div>

            {/* Active SD Projects & Recent Photo Scans */}
            <div className="space-y-6">
              <div className="bg-white rounded-2xl ring-1 ring-slate-200/80 shadow-2xs p-5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
                      <Briefcase className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="text-xs font-semibold text-slate-500">
                        Open SD Software Receivables
                      </div>
                      <div className="text-lg font-bold text-slate-900 tabular-nums">
                        Rs. {formatPKR(data.sdOutstanding)}
                      </div>
                    </div>
                  </div>
                  <Link
                    href={`/ledgers?month=${month}`}
                    className="p-2 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 transition-colors"
                  >
                    <ArrowUpRight className="w-4 h-4" />
                  </Link>
                </div>
                <p className="mt-2 text-xs text-slate-500">
                  Across <span className="font-semibold text-slate-700">{data.sdActiveCount}</span> active software projects
                </p>
              </div>

              <div className="bg-white rounded-2xl ring-1 ring-slate-200/80 shadow-2xs p-5">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Recent Photo Scans
                  </h3>
                  <Link
                    href={`/reconcile?month=${month}`}
                    className="text-xs font-semibold text-indigo-600 hover:text-indigo-700"
                  >
                    Open Workbench
                  </Link>
                </div>
                {data.recentBatches.length === 0 ? (
                  <div className="text-center py-6 bg-slate-50 rounded-xl border border-dashed border-slate-200">
                    <p className="text-xs text-slate-500">No photos scanned yet for {formatFiscalMonth(month)}.</p>
                    <Link
                      href={`/reconcile?month=${month}`}
                      className="inline-flex items-center gap-1.5 mt-2 text-xs font-semibold text-indigo-600"
                    >
                      <ScanLine className="w-3.5 h-3.5" /> Drop WhatsApp Photos →
                    </Link>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {data.recentBatches.map((b) => (
                      <div
                        key={b.id}
                        className="flex items-start justify-between gap-2 p-2.5 rounded-xl bg-slate-50/80 border border-slate-100"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-800 truncate">
                            {b.fileName}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate mt-0.5">
                            {b.mathSummary || b.sourceType}
                          </div>
                        </div>
                        {b.mathVerified ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                        ) : (
                          <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Pending Monthly SLA Payers */}
          <div className="bg-white rounded-2xl ring-1 ring-slate-200/80 shadow-2xs p-6">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Clock className="w-4 h-4 text-amber-500" />
                  Pending Monthly SLA Collections ({s.missingSlaCustomers.length})
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Active contract customers with no Cash or Bank receipt recorded yet for {formatFiscalMonth(month)}
                </p>
              </div>
              <Link
                href={`/matrix?month=${month}`}
                className="text-xs font-semibold text-indigo-600 hover:text-indigo-700"
              >
                View Full Jul–Jun Matrix →
              </Link>
            </div>
            <div className="flex flex-wrap gap-2">
              {s.missingSlaCustomers.slice(0, 24).map((c) => (
                <span
                  key={c.id}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium bg-amber-50/80 text-amber-800 ring-1 ring-amber-200/70"
                >
                  <span>{c.name}</span>
                  <span className="text-amber-600/80 tabular-nums">
                    ({formatPKR(c.expectedRate)})
                  </span>
                </span>
              ))}
              {s.missingSlaCustomers.length > 24 && (
                <span className="px-3 py-1.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-600">
                  +{s.missingSlaCustomers.length - 24} more
                </span>
              )}
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}

function KpiCard({
  label,
  value,
  sub,
  icon: Icon,
  tone,
}: {
  label: string;
  value: string;
  sub: string;
  icon: React.ComponentType<{ className?: string }>;
  tone: "indigo" | "emerald" | "slate" | "violet" | "rose";
}) {
  const tones = {
    indigo: "bg-indigo-50 text-indigo-600",
    emerald: "bg-emerald-50 text-emerald-600",
    slate: "bg-slate-100 text-slate-700",
    violet: "bg-violet-50 text-violet-600",
    rose: "bg-rose-50 text-rose-600",
  };
  return (
    <div className="bg-white rounded-2xl ring-1 ring-slate-200/80 shadow-2xs px-4 py-3 hover:ring-indigo-200 transition-all">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold text-slate-500">{label}</span>
        <div className={`w-7 h-7 rounded-lg flex items-center justify-center ${tones[tone]}`}>
          <Icon className="w-3.5 h-3.5" />
        </div>
      </div>
      <div className="mt-1.5 text-lg font-bold tracking-tight text-slate-900 tabular-nums">
        {value}
      </div>
      <div className="mt-0.5 text-[11px] font-medium text-slate-500 tabular-nums">{sub}</div>
    </div>
  );
}

export default function HomePage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-slate-500">Loading AWM Finance...</div>}>
      <DashboardContent />
    </Suspense>
  );
}
