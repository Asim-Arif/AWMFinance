"use client";

import React, { useEffect, useState, useCallback, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { Lock, Users, HeartHandshake, Plus, CheckCircle2, PieChart, Table2, SlidersHorizontal, Trash2 } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { formatFiscalMonth, formatPKR, getFiscalYear } from "@/lib/money";

interface ClosingPayload {
  summary: {
    isLocked: boolean;
    bankOpening: number;
    cashOpening: number;
    totalForward: number;
    bankCredits: number;
    bankDebits: number;
    btcInflowToCash: number;
    bankClosing: number;
    cashReceipts: number;
    cashExpenses: number;
    cashDrawings: number;
    cashClosing: number;
    totalBalance: number;
    totalContract: number;
    totalSoftware: number;
    totalOther: number;
    totalExpenses: number;
    donationOpening: number;
    donationAccrued: number;
    donationPaid: number;
    donationPayable: number;
    custodyBreakdown: Array<{ holder: string; amount: number }>;
  };
  drawings: Array<{
    id: number;
    entryDate: string;
    amount: number;
    paymentMode: string;
    notes: string | null;
    member: { name: string };
  }>;
  teamMembers: Array<{ id: number; name: string; role: string }>;
}

interface YearlySummaryPayload {
  fy: string;
  months: string[];
  rows: {
    contract: Record<string, number>;
    software: Record<string, number>;
    otherIncome: Record<string, number>;
    expenses: Record<string, number>;
    donationAccrued: Record<string, number>;
    donationPaid: Record<string, number>;
    donationPayableRunning: Record<string, number>;
    takenByPerson: Record<string, Record<string, number>>;
    netBalance: Record<string, number>;
  };
  totals: {
    contract: number;
    software: number;
    otherIncome: number;
    expenses: number;
    donationAccrued: number;
    donationPaid: number;
    donationPayable: number;
    takenByPerson: Record<string, number>;
    netBalance: number;
  };
  profitForDistribution: number;
  profitSplits: Array<{
    name: string;
    pct: number;
    grossShare: number;
    taken: number;
    remaining: number;
  }>;
  salaryMatrix: Array<{
    name: string;
    byMonth: Record<string, number>;
    ytdTotal: number;
  }>;
  salaryColumnTotals: Record<string, number>;
  ytdSalariesTotal: number;
  totalCompensation: Array<{
    name: string;
    pct: number;
    ytdSalary: number;
    profitShare: number;
    totalEarned: number;
    shareTaken: number;
    remainingShare: number;
  }>;
}

interface FixedExpenseItem {
  id: number;
  name: string;
  category: string;
  amount: number;
  paymentMode: string;
  isActive: boolean;
}

function ClosingContent() {
  const params = useSearchParams();
  const [month, setMonth] = useState(params.get("month") || "2026-10");
  const [viewTab, setViewTab] = useState<"MONTHLY" | "YEARLY" | "SALARIES" | "FIXED">("MONTHLY");
  const [data, setData] = useState<ClosingPayload | null>(null);
  const [yearly, setYearly] = useState<YearlySummaryPayload | null>(null);
  const [fixedItems, setFixedItems] = useState<FixedExpenseItem[]>([]);
  const [fixedTotal, setFixedTotal] = useState(0);
  const [newFixName, setNewFixName] = useState("");
  const [newFixCat, setNewFixCat] = useState("OFFICE");
  const [newFixAmt, setNewFixAmt] = useState("");
  const [memberId, setMemberId] = useState("");
  const [amount, setAmount] = useState("");
  const [mode, setMode] = useState("CASH");
  const [notes, setNotes] = useState("");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const fy = getFiscalYear(month);

  const load = useCallback(async () => {
    const [r1, r2, r3] = await Promise.all([
      fetch(`/api/reconcile?month=${month}`),
      fetch(`/api/yearly-summary?fy=${fy}`),
      fetch(`/api/fixed-expenses`),
    ]);
    setData(await r1.json());
    setYearly(await r2.json());
    const fx = await r3.json();
    setFixedItems(fx.items || []);
    setFixedTotal(fx.totalActive || 0);
  }, [month, fy]);

  useEffect(() => {
    load();
  }, [load]);

  async function runAction(payload: Record<string, unknown>, msg: string) {
    setStatusMsg(null);
    const res = await fetch("/api/reconcile", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...payload, fiscalMonth: month }),
    });
    if (res.ok) {
      setStatusMsg(msg);
      await load();
    }
  }

  async function handleAddDrawing(e: React.FormEvent) {
    e.preventDefault();
    if (!memberId || !amount) return;
    await runAction(
      {
        action: "ADD_DRAWING",
        memberId: Number(memberId),
        amount: Number(amount),
        paymentMode: mode,
        notes,
      },
      "Partner drawing recorded."
    );
    setAmount("");
    setNotes("");
  }

  const s = data?.summary;

  return (
    <AppShell
      month={month}
      onMonthChange={setMonth}
      title={`Monthly Closing — ${formatFiscalMonth(month)}`}
      subtitle="Cash & Bank Reconciliation, Salaries, 10% Donation & Partner Drawings"
      actions={
        <div className="flex items-center gap-2">
          <button
            onClick={() =>
              runAction(
                { action: "POPULATE_FIXED_EXPENSES" },
                `Populated all active Fix Monthly Expenses (Salaries + Arfan Mobile + AI Sub = Rs. ${formatPKR(fixedTotal)}) for ${formatFiscalMonth(month)}.`
              )
            }
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-700 ring-1 ring-slate-200 text-xs font-semibold cursor-pointer"
          >
            <Users className="w-3.5 h-3.5" />
            Populate Fix Monthly Expenses
          </button>
          {s?.isLocked ? (
            <button
              onClick={() =>
                runAction(
                  { action: "UNLOCK_MONTH" },
                  "Month unlocked — you can now edit entries in the Audit Workbench."
                )
              }
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" />
              Unlock Month
            </button>
          ) : (
            <button
              onClick={() =>
                runAction(
                  { action: "LOCK_MONTH" },
                  "Month locked & closing balances carried forward to next month!"
                )
              }
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" />
              Lock & Carry Forward
            </button>
          )}
        </div>
      }
    >
      {statusMsg && (
        <div className="mb-5 px-4 py-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          {statusMsg}
        </div>
      )}

      {/* Clean Tab Switcher: Monthly Statement vs FY Yearly Summary & Profit Split */}
      <div className="mb-5 flex items-center gap-1 bg-white p-1 rounded-xl ring-1 ring-slate-200/80 w-fit">
        <button
          onClick={() => setViewTab("MONTHLY")}
          className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
            viewTab === "MONTHLY" ? "bg-indigo-600 text-white shadow-2xs" : "text-slate-600 hover:text-slate-900"
          }`}
        >
          <Table2 className="w-3.5 h-3.5" />
          Monthly Statement ({formatFiscalMonth(month)})
        </button>
        <button
          onClick={() => setViewTab("YEARLY")}
          className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
            viewTab === "YEARLY" ? "bg-indigo-600 text-white shadow-2xs" : "text-slate-600 hover:text-slate-900"
          }`}
        >
          <PieChart className="w-3.5 h-3.5" />
          FY {fy} Yearly Summary &amp; Profit Split
        </button>
        <button
          onClick={() => setViewTab("SALARIES")}
          className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
            viewTab === "SALARIES" ? "bg-indigo-600 text-white shadow-2xs" : "text-slate-600 hover:text-slate-900"
          }`}
        >
          <Users className="w-3.5 h-3.5" />
          Salaries &amp; Total Payout
        </button>
        <button
          onClick={() => setViewTab("FIXED")}
          className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
            viewTab === "FIXED" ? "bg-indigo-600 text-white shadow-2xs" : "text-slate-600 hover:text-slate-900"
          }`}
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          Manage Fix Expenses ({fixedItems.filter((f) => f.isActive).length})
        </button>
      </div>

      {viewTab === "FIXED" ? (
        <div className="space-y-5">
          {/* Add New Fixed Monthly Charge */}
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!newFixName.trim() || !newFixAmt) return;
              await fetch("/api/fixed-expenses", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  name: newFixName,
                  category: newFixCat,
                  amount: Number(newFixAmt),
                  paymentMode: "CASH",
                }),
              });
              setNewFixName("");
              setNewFixAmt("");
              setStatusMsg(`Added "${newFixName}" to Fix Monthly Expenses.`);
              await load();
            }}
            className="bg-white rounded-2xl ring-1 ring-slate-200/80 shadow-2xs p-4 flex flex-wrap items-center gap-3 text-xs"
          >
            <input
              type="text"
              required
              placeholder="New fixed charge (e.g. Salary-NewDev or Internet Bill)"
              value={newFixName}
              onChange={(e) => setNewFixName(e.target.value)}
              className="flex-1 min-w-[220px] px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 focus:bg-white"
            />
            <select
              value={newFixCat}
              onChange={(e) => setNewFixCat(e.target.value)}
              className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 font-semibold"
            >
              <option value="SALARY">SALARY</option>
              <option value="OFFICE">OFFICE</option>
              <option value="RENT">RENT</option>
              <option value="OTHER">OTHER</option>
            </select>
            <input
              type="number"
              required
              placeholder="Monthly Amount (PKR)"
              value={newFixAmt}
              onChange={(e) => setNewFixAmt(e.target.value)}
              className="w-40 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 font-bold tabular-nums focus:bg-white"
            />
            <button
              type="submit"
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Add Fix Charge
            </button>
          </form>

          {/* Manageable Table of Fixed Monthly Charges */}
          <div className="bg-white rounded-2xl ring-1 ring-slate-200/80 shadow-2xs overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Fix Monthly Expenses Template (Salaries + Recurring Office Charges)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Revise any salary or recurring charge below — used whenever you click &quot;Populate Fix Monthly Expenses&quot;
                </p>
              </div>
              <div className="text-xs font-bold text-slate-900 tabular-nums">
                Active Monthly Total: Rs. {formatPKR(fixedTotal)}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs tabular-nums">
                <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="py-3 px-4">Expense Name</th>
                    <th className="py-3 px-3">Category</th>
                    <th className="py-3 px-4 text-right">Monthly Amount (PKR)</th>
                    <th className="py-3 px-3 text-center">Status</th>
                    <th className="py-3 px-4 text-right">Delete</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {fixedItems.map((item) => (
                    <tr key={item.id} className={`hover:bg-slate-50/80 ${!item.isActive ? "opacity-50" : ""}`}>
                      <td className="py-2.5 px-4 font-semibold text-slate-900">{item.name}</td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-semibold ${
                            item.category === "SALARY"
                              ? "bg-indigo-50 text-indigo-700"
                              : "bg-amber-50 text-amber-800"
                          }`}
                        >
                          {item.category}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <input
                          type="number"
                          defaultValue={item.amount}
                          onBlur={async (e) => {
                            const val = Number(e.target.value);
                            if (Number.isFinite(val) && val !== item.amount) {
                              await fetch("/api/fixed-expenses", {
                                method: "PATCH",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({ id: item.id, amount: val }),
                              });
                              setStatusMsg(`Updated "${item.name}" to Rs. ${formatPKR(val)}.`);
                              await load();
                            }
                          }}
                          className="w-28 text-right px-2 py-1 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:border-indigo-400 font-bold text-slate-900 tabular-nums"
                        />
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <button
                          onClick={async () => {
                            await fetch("/api/fixed-expenses", {
                              method: "PATCH",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({ id: item.id, isActive: !item.isActive }),
                            });
                            await load();
                          }}
                          className={`px-2.5 py-1 rounded-full text-[10px] font-semibold cursor-pointer ${
                            item.isActive
                              ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                              : "bg-slate-100 text-slate-500"
                          }`}
                        >
                          {item.isActive ? "Active" : "Paused"}
                        </button>
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <button
                          onClick={async () => {
                            await fetch("/api/fixed-expenses", {
                              method: "DELETE",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({ id: item.id }),
                            });
                            await load();
                          }}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                          title="Remove fixed charge"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : viewTab === "SALARIES" && yearly ? (
        <div className="space-y-6">
          {/* Partner Total Compensation (Salary + Profit Share) */}
          <div className="bg-white rounded-2xl ring-1 ring-slate-200/80 shadow-2xs overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Partner Total Compensation — Salary + Profit Share (FY {yearly.fy})
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Combined view of YTD Salaries paid plus each partner&apos;s Profit Distribution share
                </p>
              </div>
              <div className="text-xs font-semibold text-slate-600 tabular-nums">
                YTD Total Payroll:{" "}
                <span className="font-bold text-slate-900">
                  Rs. {formatPKR(yearly.ytdSalariesTotal)}
                </span>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs tabular-nums">
                <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="py-3 px-5">Partner</th>
                    <th className="py-3 px-3 text-right">Share %</th>
                    <th className="py-3 px-4 text-right">YTD Salary Paid</th>
                    <th className="py-3 px-4 text-right">Profit Share (FY)</th>
                    <th className="py-3 px-4 text-right bg-indigo-50/50 text-indigo-800">Total Earned</th>
                    <th className="py-3 px-4 text-right">Share Taken</th>
                    <th className="py-3 px-5 text-right">Remaining Share Due</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {yearly.totalCompensation.map((p) => (
                    <tr key={p.name} className="hover:bg-slate-50/80">
                      <td className="py-3 px-5 font-bold text-slate-900">{p.name}</td>
                      <td className="py-3 px-3 text-right">
                        <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 font-semibold text-[11px]">
                          {p.pct}%
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right text-slate-700 font-medium">
                        {p.ytdSalary > 0 ? `Rs. ${formatPKR(p.ytdSalary)}` : "—"}
                      </td>
                      <td className="py-3 px-4 text-right text-slate-700 font-medium">
                        Rs. {formatPKR(p.profitShare)}
                      </td>
                      <td className="py-3 px-4 text-right font-bold text-indigo-700 bg-indigo-50/30">
                        Rs. {formatPKR(p.totalEarned)}
                      </td>
                      <td className="py-3 px-4 text-right text-rose-600 font-medium">
                        {p.shareTaken > 0 ? `−${formatPKR(p.shareTaken)}` : "0"}
                      </td>
                      <td className="py-3 px-5 text-right font-bold text-emerald-700">
                        Rs. {formatPKR(p.remainingShare)}
                      </td>
                    </tr>
                  ))}
                  <tr className="bg-slate-900 text-white font-bold">
                    <td className="py-3 px-5">Total Partners</td>
                    <td className="py-3 px-3 text-right">100%</td>
                    <td className="py-3 px-4 text-right">
                      Rs. {formatPKR(yearly.totalCompensation.reduce((s, p) => s + p.ytdSalary, 0))}
                    </td>
                    <td className="py-3 px-4 text-right">
                      Rs. {formatPKR(yearly.totalCompensation.reduce((s, p) => s + p.profitShare, 0))}
                    </td>
                    <td className="py-3 px-4 text-right text-indigo-300">
                      Rs. {formatPKR(yearly.totalCompensation.reduce((s, p) => s + p.totalEarned, 0))}
                    </td>
                    <td className="py-3 px-4 text-right text-rose-300">
                      {formatPKR(yearly.totalCompensation.reduce((s, p) => s + p.shareTaken, 0))}
                    </td>
                    <td className="py-3 px-5 text-right text-emerald-400">
                      Rs. {formatPKR(yearly.totalCompensation.reduce((s, p) => s + p.remainingShare, 0))}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* Full Staff Monthly Salaries Matrix (Jul-Jun) */}
          <div className="bg-white rounded-2xl ring-1 ring-slate-200/80 shadow-2xs overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100">
              <h3 className="text-sm font-bold text-slate-900">
                FY {yearly.fy} Monthly Salaries Matrix (All Staff)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Every monthly salary posted across {yearly.salaryMatrix.length} team members
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs tabular-nums">
                <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="sticky left-0 z-10 bg-slate-50 py-3 px-4 min-w-[155px] border-r border-slate-200/80">
                      Staff Member
                    </th>
                    {yearly.months.map((m) => (
                      <th
                        key={m}
                        className={`py-3 px-2.5 text-right min-w-[78px] ${
                          m === month ? "bg-indigo-50/70 text-indigo-700" : ""
                        }`}
                      >
                        {formatFiscalMonth(m).split(",")[0]}
                      </th>
                    ))}
                    <th className="py-3 px-4 text-right min-w-[100px] bg-slate-100/80 font-bold text-slate-800">
                      YTD Total
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {yearly.salaryMatrix.map((row) => (
                    <YearlyRow
                      key={row.name}
                      label={row.name}
                      values={row.byMonth}
                      total={row.ytdTotal}
                      months={yearly.months}
                      activeMonth={month}
                    />
                  ))}
                  <tr className="bg-slate-900 text-white font-bold">
                    <td className="sticky left-0 z-10 bg-slate-900 py-3 px-4 border-r border-slate-700">
                      Total Monthly Salaries
                    </td>
                    {yearly.months.map((m) => (
                      <td key={m} className="py-3 px-2.5 text-right">
                        {yearly.salaryColumnTotals[m] ? formatPKR(yearly.salaryColumnTotals[m]) : "·"}
                      </td>
                    ))}
                    <td className="py-3 px-4 text-right text-emerald-400">
                      {formatPKR(yearly.ytdSalariesTotal)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : viewTab === "YEARLY" && yearly ? (
        <div className="space-y-6">
          {/* Yearly Summary Jul-Jun Matrix */}
          <div className="bg-white rounded-2xl ring-1 ring-slate-200/80 shadow-2xs overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  FY {yearly.fy} Yearly Summary (Jul – Jun)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Auto-calculated from verified Contracts, Software, Expenses, Donations &amp; Drawings
                </p>
              </div>
              <div className="text-xs font-semibold text-slate-600 tabular-nums">
                Distributable Profit:{" "}
                <span className="text-emerald-700 font-bold">
                  Rs. {formatPKR(yearly.profitForDistribution)}
                </span>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs tabular-nums">
                <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="sticky left-0 z-10 bg-slate-50 py-3 px-4 min-w-[165px] border-r border-slate-200/80">
                      Description
                    </th>
                    {yearly.months.map((m) => (
                      <th
                        key={m}
                        className={`py-3 px-2.5 text-right min-w-[80px] ${
                          m === month ? "bg-indigo-50/70 text-indigo-700" : ""
                        }`}
                      >
                        {formatFiscalMonth(m).split(",")[0]}
                      </th>
                    ))}
                    <th className="py-3 px-4 text-right min-w-[100px] bg-slate-100/80 font-bold text-slate-800">
                      Total
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  <YearlyRow label="Contract" values={yearly.rows.contract} total={yearly.totals.contract} months={yearly.months} activeMonth={month} tone="pos" />
                  <YearlyRow label="Software" values={yearly.rows.software} total={yearly.totals.software} months={yearly.months} activeMonth={month} tone="pos" />
                  <YearlyRow label="Other Income" values={yearly.rows.otherIncome} total={yearly.totals.otherIncome} months={yearly.months} activeMonth={month} tone="pos" />
                  <YearlyRow label="Expenses" values={yearly.rows.expenses} total={yearly.totals.expenses} months={yearly.months} activeMonth={month} tone="neg" />
                  <YearlyRow label="Donation Accrued (10%)" values={yearly.rows.donationAccrued} total={yearly.totals.donationAccrued} months={yearly.months} activeMonth={month} tone="muted" />
                  <YearlyRow label="Donation Paid" values={yearly.rows.donationPaid} total={yearly.totals.donationPaid} months={yearly.months} activeMonth={month} tone="neg" />
                  {Object.entries(yearly.rows.takenByPerson).map(([person, vals]) => (
                    <YearlyRow
                      key={person}
                      label={`${person} - Taken`}
                      values={vals}
                      total={yearly.totals.takenByPerson[person] || 0}
                      months={yearly.months}
                      activeMonth={month}
                    />
                  ))}
                  <tr className="bg-slate-900 text-white font-bold">
                    <td className="sticky left-0 z-10 bg-slate-900 py-3 px-4 border-r border-slate-700">
                      Net Monthly Balance
                    </td>
                    {yearly.months.map((m) => (
                      <td key={m} className="py-3 px-2.5 text-right">
                        {yearly.rows.netBalance[m] ? formatPKR(yearly.rows.netBalance[m]) : "·"}
                      </td>
                    ))}
                    <td className="py-3 px-4 text-right text-emerald-400">
                      {formatPKR(yearly.totals.netBalance)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* Profit for Distribution (% Splits Card) */}
          <div className="bg-white rounded-2xl ring-1 ring-slate-200/80 shadow-2xs p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Profit for Distribution (FY {yearly.fy})
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                  Pool = Total Income ({formatPKR(yearly.totals.contract + yearly.totals.software + yearly.totals.otherIncome)}) − Expenses ({formatPKR(yearly.totals.expenses)}) − 10% Donation ({formatPKR(yearly.totals.donationAccrued)}) ={" "}
                  <span className="font-bold text-slate-900">
                    Rs. {formatPKR(yearly.profitForDistribution)}
                  </span>
                </p>
              </div>
              {(() => {
                const totalPct = yearly.profitSplits.reduce((s, p) => s + p.pct, 0);
                return (
                  <span
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                      totalPct === 100
                        ? "bg-emerald-50 text-emerald-700"
                        : "bg-amber-50 text-amber-800 ring-1 ring-amber-200"
                    }`}
                  >
                    Total Split: {totalPct}%
                  </span>
                );
              })()}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              {yearly.profitSplits.map((p) => (
                <div
                  key={p.name}
                  className="rounded-2xl bg-slate-50/90 ring-1 ring-slate-200/70 p-4 space-y-2 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-900 text-sm">{p.name}</span>
                    <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 font-bold text-[11px]">
                      {p.pct}%
                    </span>
                  </div>
                  <div className="space-y-1 tabular-nums pt-1">
                    <div className="flex justify-between text-slate-600">
                      <span>Gross Share</span>
                      <span className="font-semibold text-slate-900">Rs. {formatPKR(p.grossShare)}</span>
                    </div>
                    <div className="flex justify-between text-slate-500">
                      <span>Taken</span>
                      <span className="text-rose-600 font-medium">−{formatPKR(p.taken)}</span>
                    </div>
                    <div className="flex justify-between pt-1.5 border-t border-slate-200 font-bold">
                      <span className="text-slate-700">Remaining</span>
                      <span className="text-emerald-700">Rs. {formatPKR(p.remaining)}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : !s ? (
        <div className="h-40 rounded-2xl bg-white ring-1 ring-slate-200/80 animate-pulse" />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Column 1: Cash & Bank Closing Statement */}
          <div className="lg:col-span-2 bg-white rounded-2xl ring-1 ring-slate-200/80 shadow-2xs p-6 space-y-6">
            <h2 className="text-sm font-bold text-slate-900">
              Bank & Cash Closing Statement
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-2xl bg-slate-50/90 p-4 ring-1 ring-slate-200/60 space-y-2.5 text-xs">
                <div className="font-bold text-indigo-700 uppercase tracking-wider text-[11px]">
                  Bank Account (Alfalah)
                </div>
                <Line label="Bank Forward (Opening)" value={s.bankOpening} />
                <Line label="+ Bank Credits (Deposits/IBFT)" value={s.bankCredits} tone="pos" />
                <Line label="− Bank Debits (BTC/Rent/Don.)" value={-s.bankDebits} tone="neg" />
                <div className="pt-2 border-t border-slate-200">
                  <Line label="Bank Closing Balance" value={s.bankClosing} bold />
                </div>
              </div>

              <div className="rounded-2xl bg-slate-50/90 p-4 ring-1 ring-slate-200/60 space-y-2.5 text-xs">
                <div className="font-bold text-emerald-700 uppercase tracking-wider text-[11px]">
                  Cash Register (Arfan)
                </div>
                <Line label="Cash Forward (Opening)" value={s.cashOpening} />
                <Line label="+ Cash Receipts (Paper)" value={s.cashReceipts} tone="pos" />
                <Line label="+ Bank-to-Cash (BTC)" value={s.btcInflowToCash} tone="pos" />
                <Line label="− Cash Expenses & Salaries" value={-s.cashExpenses} tone="neg" />
                <Line label="− Cash Partner Drawings" value={-s.cashDrawings} tone="neg" />
                <div className="pt-2 border-t border-slate-200">
                  <Line label="Closing Cash" value={s.cashClosing} bold />
                </div>
              </div>
            </div>

            {/* Grand Total Bar */}
            <div className="rounded-2xl bg-slate-900 text-white p-5 flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
                  Combined Closing Balance (Bank + Cash)
                </div>
                <div className="text-2xl font-bold tabular-nums mt-1">
                  Rs. {formatPKR(s.totalBalance)}
                </div>
              </div>
              <div className="flex flex-wrap gap-6 text-xs">
                <div>
                  <div className="text-slate-400">Contracts</div>
                  <div className="font-bold tabular-nums mt-0.5">{formatPKR(s.totalContract)}</div>
                </div>
                <div>
                  <div className="text-slate-400">Software</div>
                  <div className="font-bold text-emerald-400 tabular-nums mt-0.5">
                    {formatPKR(s.totalSoftware)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-400">Visits / Other</div>
                  <div className="font-bold text-amber-300 tabular-nums mt-0.5">
                    {formatPKR(s.totalOther)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-400">Expenses</div>
                  <div className="font-bold text-rose-400 tabular-nums mt-0.5">
                    {formatPKR(s.totalExpenses)}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Column 2: 10% Donation & Partner Drawings */}
          <div className="space-y-6">
            <div className="bg-white rounded-2xl ring-1 ring-slate-200/80 shadow-2xs p-5 space-y-3 text-xs">
              <div className="flex items-center gap-2 font-bold text-slate-900 text-sm">
                <HeartHandshake className="w-4 h-4 text-violet-600" />
                10% Software Donation Ledger
              </div>
              <Line label="Opening Donation Payable" value={s.donationOpening} />
              <Line label="+ 10% of Software Income" value={s.donationAccrued} tone="pos" />
              <Line label="− Donation Paid This Month" value={-s.donationPaid} tone="neg" />
              <div className="pt-2 border-t border-slate-100">
                <Line label="Net Donation Payable" value={s.donationPayable} bold />
              </div>
            </div>

            <div className="bg-white rounded-2xl ring-1 ring-slate-200/80 shadow-2xs p-5 space-y-4">
              <div className="font-bold text-slate-900 text-sm">
                Partner / Team Drawings (Taken)
              </div>

              <form onSubmit={handleAddDrawing} className="space-y-2.5">
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={memberId}
                    onChange={(e) => setMemberId(e.target.value)}
                    required
                    className="text-xs rounded-xl border border-slate-200 px-3 py-2 bg-slate-50"
                  >
                    <option value="">Select Member</option>
                    {data?.teamMembers.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={mode}
                    onChange={(e) => setMode(e.target.value)}
                    className="text-xs rounded-xl border border-slate-200 px-3 py-2 bg-slate-50"
                  >
                    <option value="CASH">Cash</option>
                    <option value="BANK">Bank</option>
                  </select>
                </div>
                <input
                  type="number"
                  placeholder="Amount (PKR) e.g. 50000"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  required
                  className="w-full text-xs rounded-xl border border-slate-200 px-3 py-2 bg-slate-50 tabular-nums"
                />
                <input
                  type="text"
                  placeholder="Note (e.g. Cash Imran 50k)"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full text-xs rounded-xl border border-slate-200 px-3 py-2 bg-slate-50"
                />
                <button
                  type="submit"
                  className="w-full flex items-center justify-center gap-1.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Record Drawing
                </button>
              </form>

              <div className="divide-y divide-slate-100 text-xs pt-2">
                {data?.drawings.length === 0 ? (
                  <p className="text-slate-400 text-center py-3">No drawings recorded this month.</p>
                ) : (
                  data?.drawings.map((d) => (
                    <div key={d.id} className="py-2 flex items-center justify-between gap-2">
                      <div>
                        <span className="font-semibold text-slate-800">{d.member.name}</span>
                        <span className="ml-1.5 text-[10px] text-slate-400">{d.paymentMode}</span>
                        {d.notes && <div className="text-[11px] text-slate-500">{d.notes}</div>}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-bold text-slate-900 tabular-nums">
                          {formatPKR(d.amount)}
                        </span>
                        {!s.isLocked && (
                          <button
                            type="button"
                            onClick={async () => {
                              const ok = window.confirm(
                                `Delete drawing for ${d.member.name} (Rs. ${formatPKR(d.amount)})?`
                              );
                              if (!ok) return;
                              const res = await fetch("/api/reconcile", {
                                method: "PATCH",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({
                                  action: "DELETE_ITEM",
                                  itemType: "DRAWING",
                                  id: d.id,
                                  fiscalMonth: month,
                                }),
                              });
                              if (res.ok) {
                                setStatusMsg(
                                  `Deleted drawing for ${d.member.name} (Rs. ${formatPKR(d.amount)}).`
                                );
                              } else {
                                try {
                                  const err = await res.json();
                                  setStatusMsg(err?.error || "Failed to delete drawing.");
                                } catch {
                                  setStatusMsg("Failed to delete drawing.");
                                }
                              }
                              await load();
                            }}
                            className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                            title="Delete drawing"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}

function YearlyRow({
  label,
  values,
  total,
  months,
  activeMonth,
  tone,
}: {
  label: string;
  values: Record<string, number>;
  total: number;
  months: string[];
  activeMonth: string;
  tone?: "pos" | "neg" | "muted";
}) {
  return (
    <tr className="hover:bg-slate-50/80">
      <td className="sticky left-0 z-10 bg-white py-2.5 px-4 font-semibold text-slate-800 border-r border-slate-100">
        {label}
      </td>
      {months.map((m) => {
        const v = values[m] || 0;
        return (
          <td
            key={m}
            className={`py-2.5 px-2.5 text-right ${m === activeMonth ? "bg-indigo-50/30" : ""} ${
              v === 0
                ? "text-slate-300"
                : tone === "neg"
                ? "text-rose-600 font-medium"
                : tone === "pos"
                ? "text-slate-800 font-medium"
                : "text-slate-600"
            }`}
          >
            {v !== 0 ? formatPKR(v) : "·"}
          </td>
        );
      })}
      <td
        className={`py-2.5 px-4 text-right font-bold bg-slate-50/70 ${
          tone === "neg" ? "text-rose-600" : tone === "pos" ? "text-emerald-700" : "text-slate-900"
        }`}
      >
        {formatPKR(total)}
      </td>
    </tr>
  );
}

function Line({
  label,
  value,
  bold,
  tone,
}: {
  label: string;
  value: number;
  bold?: boolean;
  tone?: "pos" | "neg";
}) {
  return (
    <div className="flex items-center justify-between">
      <span className={bold ? "font-bold text-slate-900" : "text-slate-600"}>{label}</span>
      <span
        className={`tabular-nums ${bold ? "font-bold text-slate-900" : "font-semibold"} ${
          tone === "pos" ? "text-emerald-700" : tone === "neg" ? "text-rose-600" : ""
        }`}
      >
        {formatPKR(value)}
      </span>
    </div>
  );
}

export default function ClosingPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-slate-500">Loading Closing Statement...</div>}>
      <ClosingContent />
    </Suspense>
  );
}
