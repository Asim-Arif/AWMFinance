"use client";

import React, { useEffect, useState, useCallback, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import {
  Plus,
  X,
  Trash2,
  Sparkles,
  Wallet,
  Building2,
  Cpu,
  PieChart,
  BadgeDollarSign,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { formatFiscalMonth, formatPKR, roundPKR } from "@/lib/money";

interface MyAccountData {
  fy: string;
  throughMonth: string;
  monthsElapsed: number;
  rates: {
    salary: number;
    aristocrat: number;
    aiSub: number;
    sharePct: number;
  };
  entitlements: {
    accruedSalary: number;
    accruedAristocrat: number;
    accruedAiSub: number;
    grossShare: number;
    receivedSalary: number;
    receivedAristocrat: number;
    receivedAiSub: number;
    receivedShare: number;
    totalReceived: number;
    pendingSalary: number;
    pendingAristocrat: number;
    pendingAiSub: number;
    pendingShare: number;
    totalPending: number;
  };
  payouts: Array<{
    id: number;
    entryDate: string;
    fiscalMonth: string;
    totalAmount: number;
    description: string;
    salaryPart: number;
    aristocratPart: number;
    aiSubPart: number;
    sharePart: number;
  }>;
}

function MyAccountContent() {
  const params = useSearchParams();
  const [throughMonth, setThroughMonth] = useState(params.get("month") || "2026-10");
  const [data, setData] = useState<MyAccountData | null>(null);

  // Record Payment Modal state
  const [showModal, setShowModal] = useState(false);
  const [entryDate, setEntryDate] = useState("2026-11-02");
  const [totalAmount, setTotalAmount] = useState("");
  const [description, setDescription] = useState("");
  const [salaryPart, setSalaryPart] = useState("0");
  const [aristocratPart, setAristocratPart] = useState("0");
  const [aiSubPart, setAiSubPart] = useState("0");
  const [sharePart, setSharePart] = useState("0");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    const res = await fetch(`/api/my-account?throughMonth=${throughMonth}`);
    setData(await res.json());
  }, [throughMonth]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Strict waterfall: 1. Salaries -> 2. Aristocrat -> 3. AI Subscription -> 4. Share (remainder)
  function applyWaterfall(rawAmt: string) {
    setTotalAmount(rawAmt);
    const amt = roundPKR(Number(rawAmt || 0));
    if (!data || amt <= 0) {
      setSalaryPart("0");
      setAristocratPart("0");
      setAiSubPart("0");
      setSharePart("0");
      return;
    }
    let rem = amt;
    const sal = Math.min(rem, data.entitlements.pendingSalary);
    rem = roundPKR(rem - sal);
    const ari = Math.min(rem, data.entitlements.pendingAristocrat);
    rem = roundPKR(rem - ari);
    const ai = Math.min(rem, data.entitlements.pendingAiSub);
    rem = roundPKR(rem - ai);
    const shr = Math.max(0, rem);

    setSalaryPart(String(sal));
    setAristocratPart(String(ari));
    setAiSubPart(String(ai));
    setSharePart(String(shr));
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const res = await fetch("/api/my-account", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          entryDate,
          totalAmount: Number(totalAmount),
          description,
          salaryPart: Number(salaryPart),
          aristocratPart: Number(aristocratPart),
          aiSubPart: Number(aiSubPart),
          sharePart: Number(sharePart),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Failed to save payment");
      } else {
        setShowModal(false);
        setTotalAmount("");
        setDescription("");
        await loadData();
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: number) {
    await fetch("/api/my-account", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
    await loadData();
  }

  const e = data?.entitlements;
  const allocatedSum = roundPKR(
    Number(salaryPart || 0) +
      Number(aristocratPart || 0) +
      Number(aiSubPart || 0) +
      Number(sharePart || 0)
  );
  const diff = roundPKR(Number(totalAmount || 0) - allocatedSum);
  const isBalanced = Number(totalAmount || 0) > 0 && Math.abs(diff) < 0.05;

  return (
    <AppShell
      month={throughMonth}
      onMonthChange={setThroughMonth}
      title="My Account (Asim)"
      subtitle={`Personal Entitlement Waterfall (Accrued Jul–${formatFiscalMonth(throughMonth)} = ${data?.monthsElapsed || 4} mos) • Share auto-syncs to Yearly Summary`}
      actions={
        <button
          onClick={() => {
            setError(null);
            setShowModal(true);
          }}
          className="flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-xs transition-all cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          Record Payment Received
        </button>
      }
    >
      {!data || !e ? (
        <div className="grid grid-cols-1 md:grid-cols-5 gap-3.5">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-24 rounded-2xl bg-white ring-1 ring-slate-200/70 animate-pulse" />
          ))}
        </div>
      ) : (
        <div className="space-y-5">
          {/* Top 5 Entitlement Status Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-3.5">
            <BucketCard
              label="Pending Salaries"
              pending={e.pendingSalary}
              sub={`Accrued: ${formatPKR(e.accruedSalary)} (${data.monthsElapsed} × 230k)`}
              icon={Wallet}
              tone="indigo"
            />
            <BucketCard
              label="Pending Aristocrat"
              pending={e.pendingAristocrat}
              sub={`Accrued: ${formatPKR(e.accruedAristocrat)} (${data.monthsElapsed} × 75k)`}
              icon={Building2}
              tone="amber"
            />
            <BucketCard
              label="Pending AI Subscription"
              pending={e.pendingAiSub}
              sub={`Accrued: ${formatPKR(e.accruedAiSub)} (${data.monthsElapsed} × 7.5k)`}
              icon={Cpu}
              tone="violet"
            />
            <BucketCard
              label={`Remaining Share (${data.rates.sharePct}%)`}
              pending={e.pendingShare}
              sub={`FY Share: ${formatPKR(e.grossShare)}`}
              icon={PieChart}
              tone="emerald"
            />
            <div className="rounded-2xl bg-slate-900 text-white px-4 py-3 shadow-sm flex flex-col justify-between">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-slate-400">Total Due to Asim</span>
                <div className="w-7 h-7 rounded-lg bg-slate-800 text-emerald-400 flex items-center justify-center">
                  <BadgeDollarSign className="w-3.5 h-3.5" />
                </div>
              </div>
              <div className="mt-1.5 text-lg font-bold tabular-nums text-emerald-400">
                Rs. {formatPKR(e.totalPending)}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
                Received FY: Rs. {formatPKR(e.totalReceived)}
              </div>
            </div>
          </div>

          {/* Payout Waterfall Ledger Table */}
          <div className="bg-white rounded-2xl ring-1 ring-slate-200/80 shadow-2xs overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Payout &amp; Allocation Ledger (FY {data.fy})
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Waterfall order: Salaries → Aristocrat (75k/mo) → AI Subscription (7.5k/mo) → Profit Share
                </p>
              </div>
              <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full">
                Share auto-syncs to Asim - Taken
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs tabular-nums">
                <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="py-3 px-4 w-28">Date</th>
                    <th className="py-3 px-4 text-right w-32">Amount</th>
                    <th className="py-3 px-4">Description</th>
                    <th className="py-3 px-4 text-right w-28">Salaries</th>
                    <th className="py-3 px-4 text-right w-28">Aristocrat</th>
                    <th className="py-3 px-4 text-right w-32">AI Subscription</th>
                    <th className="py-3 px-4 text-right w-32">Share</th>
                    <th className="py-3 px-3 w-10"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.payouts.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-12 text-center text-slate-400">
                        No payouts recorded yet for FY {data.fy}. Click <strong>Record Payment Received</strong> when you add your Nov-26 payout!
                      </td>
                    </tr>
                  ) : (
                    data.payouts.map((p) => (
                      <tr key={p.id} className="hover:bg-slate-50/80">
                        <td className="py-3 px-4 font-semibold text-slate-800">{p.entryDate}</td>
                        <td className="py-3 px-4 text-right font-bold text-slate-900">
                          {formatPKR(p.totalAmount)}
                        </td>
                        <td className="py-3 px-4 text-slate-600 max-w-md">{p.description}</td>
                        <td className="py-3 px-4 text-right font-medium text-indigo-700">
                          {p.salaryPart > 0 ? formatPKR(p.salaryPart) : "—"}
                        </td>
                        <td className="py-3 px-4 text-right font-medium text-amber-700">
                          {p.aristocratPart > 0 ? formatPKR(p.aristocratPart) : "—"}
                        </td>
                        <td className="py-3 px-4 text-right font-medium text-violet-700">
                          {p.aiSubPart > 0 ? formatPKR(p.aiSubPart) : "—"}
                        </td>
                        <td className="py-3 px-4 text-right font-bold text-emerald-700">
                          {p.sharePart > 0 ? formatPKR(p.sharePart) : "—"}
                        </td>
                        <td className="py-3 px-3 text-right">
                          <button
                            onClick={() => handleDelete(p.id)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                            title="Delete payout (also removes linked Asim - Taken drawing)"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                  <tr className="bg-slate-900 text-white font-bold">
                    <td className="py-3 px-4">Total</td>
                    <td className="py-3 px-4 text-right">{formatPKR(e.totalReceived)}</td>
                    <td className="py-3 px-4 text-slate-400 font-normal">
                      {data.payouts.length} payout(s) recorded
                    </td>
                    <td className="py-3 px-4 text-right">{formatPKR(e.receivedSalary)}</td>
                    <td className="py-3 px-4 text-right">{formatPKR(e.receivedAristocrat)}</td>
                    <td className="py-3 px-4 text-right">{formatPKR(e.receivedAiSub)}</td>
                    <td className="py-3 px-4 text-right text-emerald-400">
                      {formatPKR(e.receivedShare)}
                    </td>
                    <td />
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Record Payment Waterfall Modal */}
      {showModal && data && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSave}
            className="bg-white rounded-2xl shadow-2xl ring-1 ring-slate-200 w-full max-w-lg overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Record Payment Received (Asim)</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Auto-fills Salaries → Aristocrat → AI Sub → Share based on pending through {formatFiscalMonth(throughMonth)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              {error && (
                <div className="px-3 py-2 rounded-xl bg-rose-50 text-rose-700 border border-rose-200 font-medium">
                  {error}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Date</label>
                  <input
                    type="date"
                    required
                    value={entryDate}
                    onChange={(e) => setEntryDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Total Amount Received</label>
                  <input
                    type="number"
                    required
                    placeholder="e.g. 2423897"
                    value={totalAmount}
                    onChange={(e) => applyWaterfall(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-indigo-300 bg-indigo-50/30 focus:bg-white font-bold tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Description</label>
                <textarea
                  rows={2}
                  required
                  placeholder="e.g. Salary + Aristocrat + AI Subscription + Share — Period Jul-26 to Oct-26"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white"
                />
              </div>

              {/* Waterfall Allocation Preview / Manual Override */}
              <div className="rounded-xl bg-slate-50 p-3.5 ring-1 ring-slate-200/70 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-700 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-indigo-600" />
                    Waterfall Allocation (Editable)
                  </span>
                  <button
                    type="button"
                    onClick={() => applyWaterfall(totalAmount)}
                    className="text-[11px] font-semibold text-indigo-600 hover:underline cursor-pointer"
                  >
                    Re-run Auto Waterfall
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-0.5">1. Salaries</label>
                    <input
                      type="number"
                      value={salaryPart}
                      onChange={(e) => setSalaryPart(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-0.5">2. Aristocrat</label>
                    <input
                      type="number"
                      value={aristocratPart}
                      onChange={(e) => setAristocratPart(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-0.5">3. AI Subscription</label>
                    <input
                      type="number"
                      value={aiSubPart}
                      onChange={(e) => setAiSubPart(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-emerald-700 font-semibold mb-0.5">
                      4. Share (→ Asim - Taken)
                    </label>
                    <input
                      type="number"
                      value={sharePart}
                      onChange={(e) => setSharePart(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-emerald-300 bg-emerald-50/40 font-bold text-emerald-800 tabular-nums"
                    />
                  </div>
                </div>
              </div>

              <div className="pt-2 border-t border-slate-100 flex items-center justify-between">
                <span className={`font-semibold tabular-nums ${isBalanced ? "text-emerald-700" : "text-rose-600"}`}>
                  {isBalanced
                    ? `100% Balanced (Rs. ${formatPKR(allocatedSum)})`
                    : `Difference: Rs. ${formatPKR(diff)}`}
                </span>
                <button
                  type="submit"
                  disabled={!isBalanced || saving}
                  className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white font-semibold cursor-pointer"
                >
                  {saving ? "Saving..." : "Save Payment"}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
}

function BucketCard({
  label,
  pending,
  sub,
  icon: Icon,
  tone,
}: {
  label: string;
  pending: number;
  sub: string;
  icon: React.ComponentType<{ className?: string }>;
  tone: "indigo" | "amber" | "violet" | "emerald";
}) {
  const tones = {
    indigo: "bg-indigo-50 text-indigo-600",
    amber: "bg-amber-50 text-amber-600",
    violet: "bg-violet-50 text-violet-600",
    emerald: "bg-emerald-50 text-emerald-600",
  };
  return (
    <div className="bg-white rounded-2xl ring-1 ring-slate-200/80 shadow-2xs px-4 py-3">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold text-slate-500">{label}</span>
        <div className={`w-7 h-7 rounded-lg flex items-center justify-center ${tones[tone]}`}>
          <Icon className="w-3.5 h-3.5" />
        </div>
      </div>
      <div className="mt-1.5 text-lg font-bold tracking-tight text-slate-900 tabular-nums">
        Rs. {formatPKR(pending)}
      </div>
      <div className="mt-0.5 text-[11px] font-medium text-slate-500 tabular-nums">{sub}</div>
    </div>
  );
}

export default function MyAccountPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-slate-500">Loading My Account...</div>}>
      <MyAccountContent />
    </Suspense>
  );
}
