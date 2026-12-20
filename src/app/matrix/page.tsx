"use client";

import React, { useEffect, useState, useCallback, Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Search, Plus, X } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { formatFiscalMonth, formatPKR, getFiscalYear } from "@/lib/money";

interface MatrixData {
  fy: string;
  months: string[];
  softwareByMonth: Record<string, number>;
  donationByMonth: Record<string, number>;
  columnTotals: Record<string, number>;
  rows: Array<{
    customerId: number;
    name: string;
    contractRate: number;
    slaEffectiveFrom: string | null;
    isActiveSla: boolean;
    paidThroughMonth: string | null;
    byMonth: Record<string, number>;
    total: number;
  }>;
}

function MatrixContent() {
  const params = useSearchParams();
  const [month, setMonth] = useState(params.get("month") || "2026-10");
  const [data, setData] = useState<MatrixData | null>(null);
  const [query, setQuery] = useState("");
  const [activeOnly, setActiveOnly] = useState(true);

  // Add Customer modal state
  const [showAdd, setShowAdd] = useState(false);
  const [newName, setNewName] = useState("");
  const [newRate, setNewRate] = useState("");
  const [newAliases, setNewAliases] = useState("");
  const [saving, setSaving] = useState(false);

  const fy = getFiscalYear(month);

  const loadMatrix = useCallback(() => {
    fetch(`/api/matrix?fy=${fy}`)
      .then((r) => r.json())
      .then((d) => setData(d));
  }, [fy]);

  useEffect(() => {
    loadMatrix();
  }, [loadMatrix]);

  async function handleAddCustomer(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    setSaving(true);
    try {
      const res = await fetch("/api/customers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newName,
          defaultSlaRate: Number(newRate || 0),
          slaEffectiveFrom: month,
          aliases: newAliases,
        }),
      });
      if (res.ok) {
        setShowAdd(false);
        setNewName("");
        setNewRate("");
        setNewAliases("");
        loadMatrix();
      }
    } finally {
      setSaving(false);
    }
  }

  const rows = (data?.rows || []).filter((r) => {
    if (activeOnly && !r.isActiveSla && r.total === 0) return false;
    if (query && !r.name.toLowerCase().includes(query.toLowerCase())) return false;
    return true;
  });

  return (
    <AppShell
      month={month}
      onMonthChange={setMonth}
      title={`Monthly Contracts Matrix — FY ${fy}`}
      subtitle="Live replacement for AWM_Summary (Monthly 26-27) • Auto-updated from reconciled receipts"
      actions={
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search customer..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="pl-8 pr-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-200"
            />
          </div>
          <button
            onClick={() => setActiveOnly(!activeOnly)}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer ${
              activeOnly
                ? "bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200"
                : "bg-white text-slate-600 ring-1 ring-slate-200"
            }`}
          >
            {activeOnly ? "Active Contracts" : "All Customers"}
          </button>
          <button
            onClick={() => setShowAdd(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-xs cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Customer
          </button>
        </div>
      }
    >
      {!data ? (
        <div className="h-64 rounded-2xl bg-white ring-1 ring-slate-200/80 animate-pulse" />
      ) : (
        <div className="bg-white rounded-2xl ring-1 ring-slate-200/80 shadow-2xs overflow-hidden">
          <div className="overflow-x-auto max-h-[75vh]">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 z-20 bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="sticky left-0 z-30 bg-slate-50 py-3 px-4 min-w-[170px] border-r border-slate-200/80">
                    Customer
                  </th>
                  <th className="py-3 px-3 text-right min-w-[95px] border-r border-slate-200/80">
                    Contract
                  </th>
                  {data.months.map((m) => (
                    <th
                      key={m}
                      className={`py-3 px-3 text-right min-w-[85px] ${
                        m === month ? "bg-indigo-50/70 text-indigo-700" : ""
                      }`}
                    >
                      {formatFiscalMonth(m).split(",")[0]}
                    </th>
                  ))}
                  <th className="py-3 px-4 text-right min-w-[100px] bg-slate-100/70">Total</th>
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-100 tabular-nums">
                {/* Software Income Top Summary Row */}
                <tr className="bg-emerald-50/50 font-semibold text-emerald-900">
                  <td className="sticky left-0 z-10 bg-emerald-50 py-2.5 px-4 border-r border-emerald-100">
                    Software Income
                  </td>
                  <td className="py-2.5 px-3 text-right border-r border-emerald-100">—</td>
                  {data.months.map((m) => (
                    <td key={m} className="py-2.5 px-3 text-right">
                      {data.softwareByMonth[m] ? formatPKR(data.softwareByMonth[m]) : "—"}
                    </td>
                  ))}
                  <td className="py-2.5 px-4 text-right font-bold">
                    {formatPKR(Object.values(data.softwareByMonth).reduce((s, v) => s + v, 0))}
                  </td>
                </tr>

                {/* 10% Donation Top Summary Row */}
                <tr className="bg-violet-50/50 font-semibold text-violet-900 border-b-2 border-slate-200">
                  <td className="sticky left-0 z-10 bg-violet-50 py-2.5 px-4 border-r border-violet-100">
                    Donation (10%)
                  </td>
                  <td className="py-2.5 px-3 text-right border-r border-violet-100">10%</td>
                  {data.months.map((m) => (
                    <td key={m} className="py-2.5 px-3 text-right">
                      {data.donationByMonth[m] ? formatPKR(data.donationByMonth[m]) : "—"}
                    </td>
                  ))}
                  <td className="py-2.5 px-4 text-right font-bold">
                    {formatPKR(Object.values(data.donationByMonth).reduce((s, v) => s + v, 0))}
                  </td>
                </tr>

                {/* Customer Rows */}
                {rows.map((r) => (
                  <tr key={r.customerId} className="hover:bg-slate-50/80">
                    <td className="sticky left-0 z-10 bg-white py-2.5 px-4 font-semibold text-slate-800 border-r border-slate-100">
                      <Link
                        href={`/customers?customerId=${r.customerId}&month=${month}`}
                        className="hover:text-indigo-600 hover:underline underline-offset-2"
                      >
                        {r.name}
                      </Link>
                    </td>
                    <td className="py-2.5 px-3 text-right text-slate-500 border-r border-slate-100">
                      {r.contractRate > 0 ? formatPKR(r.contractRate) : "—"}
                    </td>
                    {data.months.map((m) => {
                      const v = r.byMonth[m] || 0;
                      const isPrepaid =
                        v === 0 && Boolean(r.paidThroughMonth && m <= r.paidThroughMonth && m >= "2026-10");
                      const rateApplies = !r.slaEffectiveFrom || m >= r.slaEffectiveFrom;
                      const isUnder = rateApplies && v > 0 && r.contractRate > 0 && v < r.contractRate;
                      const isOver = rateApplies && v > 0 && r.contractRate > 0 && v > r.contractRate;
                      return (
                        <td
                          key={m}
                          className={`py-2.5 px-3 text-right ${
                            m === month ? "bg-indigo-50/30" : ""
                          } ${
                            isUnder
                              ? "text-rose-600 font-semibold"
                              : isOver
                              ? "text-indigo-700 font-semibold"
                              : v > 0
                              ? "text-slate-800"
                              : "text-slate-300"
                          }`}
                        >
                          {v > 0 ? (
                            formatPKR(v)
                          ) : isPrepaid ? (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 text-[10px] font-semibold">
                              Prepaid
                            </span>
                          ) : (
                            "·"
                          )}
                        </td>
                      );
                    })}
                    <td className="py-2.5 px-4 text-right font-bold text-slate-900 bg-slate-50/60">
                      {formatPKR(r.total)}
                    </td>
                  </tr>
                ))}

                {/* Column Totals */}
                <tr className="bg-slate-900 text-white font-bold sticky bottom-0 z-20">
                  <td className="sticky left-0 z-30 bg-slate-900 py-3 px-4 border-r border-slate-700">
                    Total Monthly Contracts
                  </td>
                  <td className="py-3 px-3 text-right border-r border-slate-700">
                    {formatPKR(rows.reduce((s, r) => s + r.contractRate, 0))}
                  </td>
                  {data.months.map((m) => (
                    <td key={m} className="py-3 px-3 text-right">
                      {formatPKR(data.columnTotals[m] || 0)}
                    </td>
                  ))}
                  <td className="py-3 px-4 text-right">
                    {formatPKR(Object.values(data.columnTotals).reduce((s, v) => s + v, 0))}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add New SLA Customer Modal */}
      {showAdd && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleAddCustomer}
            className="bg-white rounded-2xl shadow-2xl ring-1 ring-slate-200 w-full max-w-md overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Add New SLA Customer</h3>
              <button
                type="button"
                onClick={() => setShowAdd(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3.5 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Customer Name</label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g. Acme Surgical"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Monthly SLA Rate (PKR) — effective from {formatFiscalMonth(month)}
                </label>
                <input
                  type="number"
                  required
                  value={newRate}
                  onChange={(e) => setNewRate(e.target.value)}
                  placeholder="e.g. 25000"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-200"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Handwriting / Bank Aliases <span className="text-slate-400 font-normal">(optional, comma-separated)</span>
                </label>
                <input
                  type="text"
                  value={newAliases}
                  onChange={(e) => setNewAliases(e.target.value)}
                  placeholder="e.g. Acme, Acme Surg"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
                />
              </div>
              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAdd(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold cursor-pointer"
                >
                  {saving ? "Saving..." : "Save Customer"}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
}

export default function MatrixPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-slate-500">Loading Contracts Matrix...</div>}>
      <MatrixContent />
    </Suspense>
  );
}
