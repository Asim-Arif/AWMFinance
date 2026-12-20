"use client";

import React, { useEffect, useState, useCallback, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import {
  Search,
  CheckCircle2,
  Clock,
  Briefcase,
  Wallet,
  AlertCircle,
  BadgeDollarSign,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { formatFiscalMonth, formatPKR } from "@/lib/money";

interface CustomerOption {
  id: number;
  name: string;
  defaultSlaRate: number;
  isActiveSla: boolean;
}

interface CustomerLedgerData {
  fy: string;
  throughMonth: string;
  customers: CustomerOption[];
  selected: {
    id: number;
    name: string;
    defaultSlaRate: number;
    slaEffectiveFrom: string | null;
    isActiveSla: boolean;
    paidThroughMonth: string | null;
    aliases: string[];
    notes: string | null;
  } | null;
  totals: {
    totalReceivedFy: number;
    totalSlaReceivedFy: number;
    totalSoftwareReceivedFy: number;
    totalOtherReceivedFy: number;
    pendingSlaTotal: number;
    sdReceivableTotal: number;
    totalPendingDue: number;
  };
  pendingSlaMonths: Array<{
    month: string;
    expected: number;
    paid: number;
    pending: number;
    status: "UNPAID" | "PARTIAL";
  }>;
  sdProjects: Array<{
    id: number;
    orderNo: string;
    partyName: string;
    description: string;
    netAmount: number;
    totalRecovered: number;
    balance: number;
    startMonth: string | null;
    developer: string | null;
    status: string;
  }>;
  receivings: Array<{
    id: number;
    receiptDate: string;
    fiscalMonth: string;
    paymentMode: string;
    chequeNo: string | null;
    totalAmount: number;
    reconcileStatus: string;
    notes: string | null;
    allocations: Array<{
      id: number;
      category: string;
      amount: number;
      coverageMonth: string;
      sdProjectName: string | null;
    }>;
  }>;
}

function CustomerLedgerContent() {
  const params = useSearchParams();
  const [throughMonth, setThroughMonth] = useState(params.get("month") || "2026-10");
  const [selectedId, setSelectedId] = useState<string>(params.get("customerId") || "");
  const [search, setSearch] = useState("");
  const [data, setData] = useState<CustomerLedgerData | null>(null);
  const [loading, setLoading] = useState(true);

  const loadLedger = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ throughMonth });
      if (selectedId) qs.set("customerId", selectedId);
      const res = await fetch(`/api/customer-ledger?${qs.toString()}`);
      const json: CustomerLedgerData = await res.json();
      setData(json);
      if (!selectedId && json.selected?.id) {
        setSelectedId(String(json.selected.id));
      }
    } finally {
      setLoading(false);
    }
  }, [selectedId, throughMonth]);

  useEffect(() => {
    loadLedger();
  }, [loadLedger]);

  const filteredCustomers = (data?.customers || []).filter((c) =>
    c.name.toLowerCase().includes(search.toLowerCase())
  );

  // Auto-load the first matching customer when user types in the search box
  useEffect(() => {
    if (!search.trim() || filteredCustomers.length === 0) return;
    const stillVisible = filteredCustomers.some((c) => String(c.id) === selectedId);
    if (!stillVisible) {
      setSelectedId(String(filteredCustomers[0].id));
    }
  }, [search, filteredCustomers, selectedId]);

  const sel = data?.selected;
  const t = data?.totals;

  return (
    <AppShell
      month={throughMonth}
      onMonthChange={setThroughMonth}
      title={sel ? `Customer Ledger — ${sel.name}` : "Customer Ledger"}
      subtitle={`360° Receivings, Pending Monthly SLA (through ${formatFiscalMonth(throughMonth)}) & SD Software Receivables`}
      actions={
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Filter customer..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-8 pr-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs w-40 focus:outline-none focus:ring-2 focus:ring-indigo-200"
            />
          </div>
          <select
            value={selectedId}
            onChange={(e) => setSelectedId(e.target.value)}
            className="px-3 py-1.5 rounded-xl bg-indigo-50 text-indigo-800 border border-indigo-200 text-xs font-bold max-w-[220px] cursor-pointer focus:outline-none"
          >
            {filteredCustomers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} {c.defaultSlaRate > 0 ? `(${formatPKR(c.defaultSlaRate)})` : ""}
              </option>
            ))}
          </select>
        </div>
      }
    >
      {loading || !sel || !t || !data ? (
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3.5">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 rounded-2xl bg-white ring-1 ring-slate-200/70 animate-pulse" />
          ))}
        </div>
      ) : (
        <div className="space-y-5">
          {/* Customer Profile Meta Strip */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="px-3 py-1 rounded-full bg-white ring-1 ring-slate-200 font-semibold text-slate-700 tabular-nums">
              Monthly SLA: {sel.defaultSlaRate > 0 ? `Rs. ${formatPKR(sel.defaultSlaRate)}` : "No Active SLA"}
            </span>
            {sel.slaEffectiveFrom && (
              <span className="px-3 py-1 rounded-full bg-indigo-50 text-indigo-700 font-semibold">
                Rate Effective: {formatFiscalMonth(sel.slaEffectiveFrom)}
              </span>
            )}
            {sel.paidThroughMonth && (
              <span className="px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 font-semibold">
                Prepaid Through: {formatFiscalMonth(sel.paidThroughMonth)}
              </span>
            )}
            {sel.aliases.length > 0 && (
              <span className="px-3 py-1 rounded-full bg-slate-100 text-slate-500">
                Aliases: {sel.aliases.join(", ")}
              </span>
            )}
          </div>

          {/* Top 4 Executive KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
            <div className="bg-white rounded-2xl ring-1 ring-slate-200/80 shadow-2xs px-4 py-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-slate-500">
                  Total Received (FY {data.fy})
                </span>
                <div className="w-7 h-7 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
                  <Wallet className="w-3.5 h-3.5" />
                </div>
              </div>
              <div className="mt-1.5 text-lg font-bold text-slate-900 tabular-nums">
                Rs. {formatPKR(t.totalReceivedFy)}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                SLA: {formatPKR(t.totalSlaReceivedFy)} • SW: {formatPKR(t.totalSoftwareReceivedFy)}
              </div>
            </div>

            <div className="bg-white rounded-2xl ring-1 ring-slate-200/80 shadow-2xs px-4 py-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-slate-500">
                  Pending SLA (Through {formatFiscalMonth(throughMonth)})
                </span>
                <div
                  className={`w-7 h-7 rounded-lg flex items-center justify-center ${
                    t.pendingSlaTotal > 0 ? "bg-amber-50 text-amber-600" : "bg-emerald-50 text-emerald-600"
                  }`}
                >
                  <Clock className="w-3.5 h-3.5" />
                </div>
              </div>
              <div
                className={`mt-1.5 text-lg font-bold tabular-nums ${
                  t.pendingSlaTotal > 0 ? "text-amber-700" : "text-emerald-700"
                }`}
              >
                Rs. {formatPKR(t.pendingSlaTotal)}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                {data.pendingSlaMonths.length === 0
                  ? "All SLA months paid"
                  : `${data.pendingSlaMonths.length} month(s) pending`}
              </div>
            </div>

            <div className="bg-white rounded-2xl ring-1 ring-slate-200/80 shadow-2xs px-4 py-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-slate-500">
                  SD Software Receivables
                </span>
                <div className="w-7 h-7 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center">
                  <Briefcase className="w-3.5 h-3.5" />
                </div>
              </div>
              <div className="mt-1.5 text-lg font-bold text-slate-900 tabular-nums">
                Rs. {formatPKR(t.sdReceivableTotal)}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                {data.sdProjects.length} SD project(s) linked
              </div>
            </div>

            <div className="rounded-2xl bg-slate-900 text-white px-4 py-3 shadow-sm flex flex-col justify-between">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-slate-400">
                  Total Pending Receivable
                </span>
                <div className="w-7 h-7 rounded-lg bg-slate-800 text-amber-400 flex items-center justify-center">
                  <BadgeDollarSign className="w-3.5 h-3.5" />
                </div>
              </div>
              <div
                className={`mt-1.5 text-lg font-bold tabular-nums ${
                  t.totalPendingDue > 0 ? "text-amber-400" : "text-emerald-400"
                }`}
              >
                Rs. {formatPKR(t.totalPendingDue)}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-400">
                Pending SLA + Open SD Balance
              </div>
            </div>
          </div>

          {/* Pending SLA Breakdown */}
          <div className="bg-white rounded-2xl ring-1 ring-slate-200/80 shadow-2xs p-5">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3 flex items-center gap-1.5">
              {data.pendingSlaMonths.length > 0 ? (
                <AlertCircle className="w-4 h-4 text-amber-500" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-500" />
              )}
              Pending Monthly SLA Status (Jul – {formatFiscalMonth(throughMonth)})
            </h2>
            {data.pendingSlaMonths.length === 0 ? (
              <div className="text-xs text-emerald-700 bg-emerald-50/70 ring-1 ring-emerald-200/70 rounded-xl px-4 py-3 font-medium">
                No pending SLA dues for {sel.name} through {formatFiscalMonth(throughMonth)}.
              </div>
            ) : (
              <div className="flex flex-wrap gap-2.5">
                {data.pendingSlaMonths.map((pm) => (
                  <div
                    key={pm.month}
                    className="px-3.5 py-2 rounded-xl bg-amber-50/80 ring-1 ring-amber-200 text-xs tabular-nums"
                  >
                    <span className="font-bold text-amber-900">{formatFiscalMonth(pm.month)}</span>
                    <span className="mx-1.5 text-amber-400">•</span>
                    <span className="font-semibold text-amber-800">
                      Due: Rs. {formatPKR(pm.pending)}
                    </span>
                    {pm.status === "PARTIAL" && (
                      <span className="ml-1.5 text-[11px] text-amber-600">
                        (Paid {formatPKR(pm.paid)} / {formatPKR(pm.expected)})
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* SD Software Projects for this Customer */}
          <div className="bg-white rounded-2xl ring-1 ring-slate-200/80 shadow-2xs overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  SD Software Projects &amp; Receivables ({data.sdProjects.length})
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Software project contracts, recoveries, and open balances for {sel.name}
                </p>
              </div>
              <span className="text-xs font-bold text-amber-700 tabular-nums">
                Open SD Balance: Rs. {formatPKR(t.sdReceivableTotal)}
              </span>
            </div>

            {data.sdProjects.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">
                No SD software projects recorded for {sel.name}.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs tabular-nums">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="py-2.5 px-4">Order / Description</th>
                      <th className="py-2.5 px-3">Month</th>
                      <th className="py-2.5 px-3 text-right">Project Amount</th>
                      <th className="py-2.5 px-3 text-right">Recovered</th>
                      <th className="py-2.5 px-3 text-right">Receivable Balance</th>
                      <th className="py-2.5 px-4 w-32">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.sdProjects.map((p) => {
                      const pct =
                        p.netAmount > 0
                          ? Math.min(100, Math.round((p.totalRecovered / p.netAmount) * 100))
                          : 100;
                      return (
                        <tr key={p.id} className="hover:bg-slate-50/80">
                          <td className="py-2.5 px-4">
                            <div className="font-semibold text-slate-900">{p.description}</div>
                            <div className="text-[10px] text-slate-400">
                              {p.orderNo} • {p.partyName}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-slate-500">{p.startMonth || "—"}</td>
                          <td className="py-2.5 px-3 text-right font-medium text-slate-700">
                            {formatPKR(p.netAmount)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-semibold text-emerald-700">
                            {formatPKR(p.totalRecovered)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-bold">
                            {p.balance > 0 ? (
                              <span className="text-amber-700">{formatPKR(p.balance)}</span>
                            ) : (
                              <span className="text-emerald-600">Settled</span>
                            )}
                          </td>
                          <td className="py-2.5 px-4">
                            <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                              <div
                                style={{ width: `${pct}%` }}
                                className={`h-full rounded-full ${
                                  pct >= 100 ? "bg-emerald-500" : "bg-indigo-500"
                                }`}
                              />
                            </div>
                            <div className="text-[10px] text-slate-400 mt-0.5 text-right">{pct}%</div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Complete Receiving History Table */}
          <div className="bg-white rounded-2xl ring-1 ring-slate-200/80 shadow-2xs overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100">
              <h2 className="text-sm font-bold text-slate-900">
                All Receivings from {sel.name} ({data.receivings.length})
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Complete chronological history of Cash, Cheque &amp; Online receipts
              </p>
            </div>

            {data.receivings.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">
                No receipts recorded yet for {sel.name}.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs tabular-nums">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="py-2.5 px-4">Date</th>
                      <th className="py-2.5 px-3">Receipt Month</th>
                      <th className="py-2.5 px-3">Allocation / Coverage</th>
                      <th className="py-2.5 px-3">Mode / Cheque #</th>
                      <th className="py-2.5 px-4 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.receivings.map((r) => (
                      <tr key={r.id} className="hover:bg-slate-50/80">
                        <td className="py-2.5 px-4 font-medium text-slate-700">{r.receiptDate}</td>
                        <td className="py-2.5 px-3 text-slate-600 font-semibold">
                          {formatFiscalMonth(r.fiscalMonth)}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="flex flex-wrap gap-1">
                            {r.allocations.map((a) => (
                              <span
                                key={a.id}
                                className={`px-2 py-0.5 rounded-md text-[10px] font-semibold ${
                                  a.category === "SOFTWARE"
                                    ? "bg-emerald-50 text-emerald-700"
                                    : a.category === "SLA" || a.category === "MR"
                                    ? "bg-indigo-50 text-indigo-700"
                                    : "bg-slate-100 text-slate-700"
                                }`}
                              >
                                {a.category} ({formatFiscalMonth(a.coverageMonth)}): {formatPKR(a.amount)}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-slate-600">
                          <span className="font-medium">{r.paymentMode}</span>
                          {r.chequeNo && <span className="ml-1.5 text-slate-400">#{r.chequeNo}</span>}
                        </td>
                        <td className="py-2.5 px-4 text-right font-bold text-slate-900">
                          Rs. {formatPKR(r.totalAmount)}
                        </td>
                      </tr>
                    ))}
                    <tr className="bg-slate-900 text-white font-bold">
                      <td colSpan={4} className="py-3 px-4">
                        Total All-Time Receivings ({data.receivings.length} receipts)
                      </td>
                      <td className="py-3 px-4 text-right text-emerald-400">
                        Rs. {formatPKR(data.receivings.reduce((s, r) => s + r.totalAmount, 0))}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </AppShell>
  );
}

export default function CustomersPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-slate-500">Loading Customer Ledger...</div>}>
      <CustomerLedgerContent />
    </Suspense>
  );
}
