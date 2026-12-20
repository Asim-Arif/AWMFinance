"use client";

import React, { useEffect, useState, useCallback, Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Search,
  Download,
  Share2,
  Copy,
  Check,
  Users,
  ClockAlert,
  CalendarX2,
  Percent,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { formatFiscalMonth, formatPKR, getFiscalYear } from "@/lib/money";

interface PendingSlaItem {
  customerId: number;
  name: string;
  monthlyRate: number;
  pendingMonths: Array<{
    month: string;
    label: string;
    expected: number;
    paid: number;
    pending: number;
  }>;
  pendingMonthsCount: number;
  totalPending: number;
  totalPaidInPeriod: number;
}

interface PendingSlaPayload {
  fy: string;
  throughMonth: string;
  elapsedMonths: string[];
  summary: {
    customersWithPending: number;
    totalActiveSlaCustomers: number;
    totalPendingAmount: number;
    totalUnpaidCustomerMonths: number;
    collectionRatePct: number;
  };
  items: PendingSlaItem[];
}

function PendingSlaContent() {
  const params = useSearchParams();
  const [month, setMonth] = useState(params.get("month") || "2026-10");
  const [query, setQuery] = useState("");
  const [data, setData] = useState<PendingSlaPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  const fy = getFiscalYear(month);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/pending-sla?fy=${fy}&throughMonth=${month}`);
      setData(await res.json());
    } finally {
      setLoading(false);
    }
  }, [fy, month]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const filteredItems = (data?.items || []).filter((item) =>
    item.name.toLowerCase().includes(query.toLowerCase())
  );

  function buildWhatsAppText(): string {
    if (!data) return "";
    const lines: string[] = [
      `*AWM Systems — Pending SLA Report*`,
      `FY ${data.fy} (Jul through ${formatFiscalMonth(data.throughMonth)})`,
      ``,
    ];
    filteredItems.forEach((item, idx) => {
      const monthsStr = item.pendingMonths
        .map((pm) => pm.label.split(",")[0])
        .join(", ");
      lines.push(
        `${idx + 1}. *${item.name}* — Rs. ${formatPKR(item.totalPending)} (${monthsStr})`
      );
    });
    const sum = filteredItems.reduce((s, i) => s + i.totalPending, 0);
    lines.push(``);
    lines.push(`*Total Pending: Rs. ${formatPKR(sum)} (${filteredItems.length} customers)*`);
    return lines.join("\n");
  }

  function handleShareWhatsApp() {
    const text = buildWhatsAppText();
    if (!text) return;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
  }

  async function handleCopyWhatsApp() {
    const text = buildWhatsAppText();
    if (!text) return;
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  const s = data?.summary;

  return (
    <AppShell
      month={month}
      onMonthChange={setMonth}
      title={`Pending SLA Report — FY ${fy}`}
      subtitle={`All active SLA customers with unpaid/partial dues through ${formatFiscalMonth(month)}`}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleCopyWhatsApp}
            disabled={!data || filteredItems.length === 0}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-700 ring-1 ring-slate-200 text-xs font-semibold cursor-pointer disabled:opacity-40"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? "Copied!" : "Copy List"}
          </button>
          <button
            onClick={handleShareWhatsApp}
            disabled={!data || filteredItems.length === 0}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-xs cursor-pointer disabled:opacity-40"
          >
            <Share2 className="w-3.5 h-3.5" />
            Share on WhatsApp
          </button>
          <a
            href={`/api/pending-sla?fy=${fy}&throughMonth=${month}&format=xlsx`}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold shadow-xs"
          >
            <Download className="w-3.5 h-3.5" />
            Excel Export
          </a>
        </div>
      }
    >
      {loading || !s || !data ? (
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3.5">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 rounded-2xl bg-white ring-1 ring-slate-200/70 animate-pulse" />
          ))}
        </div>
      ) : (
        <div className="space-y-5">
          {/* Top 4 Compact KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
            <div className="bg-white rounded-2xl ring-1 ring-slate-200/80 shadow-2xs px-4 py-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-slate-500">Total Pending SLA</span>
                <div className="w-7 h-7 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center">
                  <ClockAlert className="w-3.5 h-3.5" />
                </div>
              </div>
              <div className="mt-1.5 text-lg font-bold text-amber-700 tabular-nums">
                Rs. {formatPKR(s.totalPendingAmount)}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                Through {formatFiscalMonth(data.throughMonth)}
              </div>
            </div>

            <div className="bg-white rounded-2xl ring-1 ring-slate-200/80 shadow-2xs px-4 py-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-slate-500">Customers Pending</span>
                <div className="w-7 h-7 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center">
                  <Users className="w-3.5 h-3.5" />
                </div>
              </div>
              <div className="mt-1.5 text-lg font-bold text-slate-900 tabular-nums">
                {s.customersWithPending}{" "}
                <span className="text-xs font-medium text-slate-400">
                  / {s.totalActiveSlaCustomers} active
                </span>
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                Excludes prepaid customers
              </div>
            </div>

            <div className="bg-white rounded-2xl ring-1 ring-slate-200/80 shadow-2xs px-4 py-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-slate-500">Unpaid Months</span>
                <div className="w-7 h-7 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center">
                  <CalendarX2 className="w-3.5 h-3.5" />
                </div>
              </div>
              <div className="mt-1.5 text-lg font-bold text-slate-900 tabular-nums">
                {s.totalUnpaidCustomerMonths}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                Total overdue customer-months
              </div>
            </div>

            <div className="bg-white rounded-2xl ring-1 ring-slate-200/80 shadow-2xs px-4 py-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-slate-500">FY Collection Rate</span>
                <div className="w-7 h-7 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
                  <Percent className="w-3.5 h-3.5" />
                </div>
              </div>
              <div className="mt-1.5 text-lg font-bold text-emerald-700 tabular-nums">
                {s.collectionRatePct}%
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                Across {data.elapsedMonths.length} elapsed month(s)
              </div>
            </div>
          </div>

          {/* Pending SLA Table */}
          <div className="bg-white rounded-2xl ring-1 ring-slate-200/80 shadow-2xs overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <div className="text-sm font-bold text-slate-900">
                Pending Customers ({filteredItems.length})
              </div>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Filter customer..."
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  className="pl-8 pr-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs w-56 focus:outline-none focus:ring-2 focus:ring-indigo-200"
                />
              </div>
            </div>

            <div className="overflow-x-auto max-h-[65vh]">
              <table className="w-full text-left border-collapse text-xs tabular-nums">
                <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="py-3 px-4 w-10">#</th>
                    <th className="py-3 px-4">Customer</th>
                    <th className="py-3 px-3 text-right">Monthly SLA</th>
                    <th className="py-3 px-4">Pending Months</th>
                    <th className="py-3 px-3 text-center">Months</th>
                    <th className="py-3 px-4 text-right">Total Pending</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredItems.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-12 text-center text-emerald-700 font-medium">
                        All active SLA customers are paid up through {formatFiscalMonth(data.throughMonth)}!
                      </td>
                    </tr>
                  ) : (
                    filteredItems.map((item, idx) => (
                      <tr key={item.customerId} className="hover:bg-slate-50/80">
                        <td className="py-3 px-4 text-slate-400 font-medium">{idx + 1}</td>
                        <td className="py-3 px-4 font-bold text-slate-900">
                          <Link
                            href={`/customers?customerId=${item.customerId}&month=${month}`}
                            className="hover:text-indigo-600 hover:underline underline-offset-2"
                          >
                            {item.name}
                          </Link>
                        </td>
                        <td className="py-3 px-3 text-right text-slate-600">
                          {formatPKR(item.monthlyRate)}
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex flex-wrap gap-1.5">
                            {item.pendingMonths.map((pm) => (
                              <span
                                key={pm.month}
                                className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 ring-1 ring-amber-200/80 text-[11px] font-semibold"
                                title={
                                  pm.paid > 0
                                    ? `Paid ${formatPKR(pm.paid)} of ${formatPKR(pm.expected)}`
                                    : `Unpaid: Rs. ${formatPKR(pm.pending)}`
                                }
                              >
                                {pm.label}
                                {pm.paid > 0 ? ` (−${formatPKR(pm.pending)})` : ""}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-center font-semibold text-slate-700">
                          {item.pendingMonthsCount}
                        </td>
                        <td className="py-3 px-4 text-right font-bold text-amber-700">
                          Rs. {formatPKR(item.totalPending)}
                        </td>
                      </tr>
                    ))
                  )}
                  {filteredItems.length > 0 && (
                    <tr className="bg-slate-900 text-white font-bold sticky bottom-0 z-10">
                      <td colSpan={4} className="py-3 px-4">
                        Total Pending SLA ({filteredItems.length} customers)
                      </td>
                      <td className="py-3 px-3 text-center">
                        {filteredItems.reduce((s, i) => s + i.pendingMonthsCount, 0)}
                      </td>
                      <td className="py-3 px-4 text-right text-amber-400">
                        Rs. {formatPKR(filteredItems.reduce((s, i) => s + i.totalPending, 0))}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}

export default function PendingSlaPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-slate-500">Loading Pending SLA Report...</div>}>
      <PendingSlaContent />
    </Suspense>
  );
}
