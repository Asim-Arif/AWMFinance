"use client";

import React, { useEffect, useState, useCallback, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { Search, Landmark, Briefcase, Clock, Plus, X, Link2 } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { formatFiscalMonth, formatPKR } from "@/lib/money";

interface BankTx {
  id: number;
  postDate: string;
  description: string;
  chequeNo: string | null;
  debit: number;
  credit: number;
  bankBalance: number;
  txType: string;
  fiscalMonth: string;
  customer: { name: string } | null;
  note: string | null;
  reconcileStatus: string;
}

interface SdProject {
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
}

interface PendingSoftware {
  allocationId: number;
  receiptId: number;
  partyName: string;
  amount: number;
  coverageMonth: string;
  receiptDate: string;
  paymentMode: string;
}

function LedgersContent() {
  const params = useSearchParams();
  const [month, setMonth] = useState(params.get("month") || "2026-10");
  const [tab, setTab] = useState<"SD" | "BANK">("SD");
  const [sdFilter, setSdFilter] = useState<"ACTIVE" | "ALL">("ACTIVE");
  const [query, setQuery] = useState("");
  const [bankTxs, setBankTxs] = useState<BankTx[]>([]);
  const [sdProjects, setSdProjects] = useState<SdProject[]>([]);
  const [pendingSoftware, setPendingSoftware] = useState<PendingSoftware[]>([]);

  // Create SD Project modal state
  const [showNewSd, setShowNewSd] = useState(false);
  const [sdParty, setSdParty] = useState("");
  const [sdDesc, setSdDesc] = useState("");
  const [sdAmount, setSdAmount] = useState("");
  const [sdDev, setSdDev] = useState("");
  const [linkAllocId, setLinkAllocId] = useState<number | null>(null);

  const loadLedgers = useCallback(() => {
    fetch(`/api/ledgers?month=ALL`)
      .then((r) => r.json())
      .then((d) => {
        setBankTxs(d.bankTxs || []);
        setSdProjects(d.sdProjects || []);
        setPendingSoftware(d.pendingSoftwarePayments || []);
      });
  }, []);

  useEffect(() => {
    loadLedgers();
  }, [loadLedgers]);

  async function linkPaymentToSd(allocationId: number, sdProjectId: number) {
    if (!sdProjectId) return;
    await fetch("/api/ledgers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "LINK_SD_PAYMENT", allocationId, sdProjectId }),
    });
    loadLedgers();
  }

  function openNewSdModal(pending?: PendingSoftware) {
    setSdParty(pending?.partyName || "");
    setSdDesc("");
    setSdAmount(pending ? String(pending.amount) : "");
    setSdDev("");
    setLinkAllocId(pending?.allocationId || null);
    setShowNewSd(true);
  }

  async function handleCreateSd(e: React.FormEvent) {
    e.preventDefault();
    if (!sdParty.trim()) return;
    await fetch("/api/ledgers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "CREATE_SD_PROJECT",
        partyName: sdParty,
        description: sdDesc || "Software Project",
        netAmount: Number(sdAmount || 0),
        startMonth: formatFiscalMonth(month),
        developer: sdDev || null,
        linkAllocationId: linkAllocId,
      }),
    });
    setShowNewSd(false);
    loadLedgers();
  }

  const filteredSd = sdProjects.filter((p) => {
    if (sdFilter === "ACTIVE" && p.balance <= 0) return false;
    if (
      query &&
      !p.partyName.toLowerCase().includes(query.toLowerCase()) &&
      !p.description.toLowerCase().includes(query.toLowerCase())
    ) {
      return false;
    }
    return true;
  });

  const filteredBank = bankTxs.filter((b) => {
    if (
      query &&
      !b.description.toLowerCase().includes(query.toLowerCase()) &&
      !(b.customer?.name || "").toLowerCase().includes(query.toLowerCase()) &&
      !(b.chequeNo || "").includes(query)
    ) {
      return false;
    }
    return true;
  });

  return (
    <AppShell
      month={month}
      onMonthChange={setMonth}
      title="Bank Ledger & SD Software Projects"
      subtitle="Live replacement for Bank Ledger (Closing Talli) and AWM_Summary (SD tab)"
      actions={
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search party, cheque #, description..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="pl-8 pr-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs w-60 focus:outline-none focus:ring-2 focus:ring-indigo-200"
            />
          </div>
          {tab === "SD" && (
            <button
              onClick={() => openNewSdModal()}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-xs cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              New SD Project
            </button>
          )}
        </div>
      }
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 bg-white p-1 rounded-xl ring-1 ring-slate-200/80">
            <button
              onClick={() => setTab("SD")}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
                tab === "SD" ? "bg-indigo-600 text-white shadow-2xs" : "text-slate-600"
              }`}
            >
              <Briefcase className="w-3.5 h-3.5" />
              SD Projects ({sdProjects.length})
              {pendingSoftware.length > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-amber-400 text-slate-900 text-[10px] font-bold">
                  {pendingSoftware.length} pending
                </span>
              )}
            </button>
            <button
              onClick={() => setTab("BANK")}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
                tab === "BANK" ? "bg-indigo-600 text-white shadow-2xs" : "text-slate-600"
              }`}
            >
              <Landmark className="w-3.5 h-3.5" />
              Bank Ledger ({bankTxs.length})
            </button>
          </div>

          {tab === "SD" && (
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => setSdFilter("ACTIVE")}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer ${
                  sdFilter === "ACTIVE"
                    ? "bg-amber-50 text-amber-800 ring-1 ring-amber-200"
                    : "bg-white text-slate-600 ring-1 ring-slate-200"
                }`}
              >
                Open Balances Only
              </button>
              <button
                onClick={() => setSdFilter("ALL")}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer ${
                  sdFilter === "ALL"
                    ? "bg-slate-900 text-white"
                    : "bg-white text-slate-600 ring-1 ring-slate-200"
                }`}
              >
                All Imported Projects
              </button>
            </div>
          )}
        </div>

        {/* Pending Software Payments Waiting for SD Linking */}
        {tab === "SD" && pendingSoftware.length > 0 && (
          <div className="bg-amber-50/70 rounded-2xl ring-1 ring-amber-200/80 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-bold text-amber-900">
                <Clock className="w-4 h-4 text-amber-600" />
                Pending Software Payments — Not Yet Linked to SD ({pendingSoftware.length})
              </div>
              <span className="text-[11px] text-amber-700">
                Link to an open SD project, create a new SD entry, or leave pending until details arrive
              </span>
            </div>

            <div className="divide-y divide-amber-200/60 bg-white rounded-xl ring-1 ring-amber-200/70">
              {pendingSoftware.map((ps) => {
                // Sort matching party's open SD projects to the top
                const sortedProjects = [...sdProjects]
                  .filter((p) => p.balance > 0)
                  .sort((a, b) => {
                    const aMatch = a.partyName.toLowerCase().includes(ps.partyName.toLowerCase()) ? 0 : 1;
                    const bMatch = b.partyName.toLowerCase().includes(ps.partyName.toLowerCase()) ? 0 : 1;
                    return aMatch - bMatch;
                  });
                return (
                  <div
                    key={ps.allocationId}
                    className="p-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <span className="font-bold text-slate-900">{ps.partyName}</span>
                      <span className="mx-2 font-bold text-emerald-700 tabular-nums">
                        Rs. {formatPKR(ps.amount)}
                      </span>
                      <span className="text-[11px] text-slate-500">
                        ({formatFiscalMonth(ps.coverageMonth)} • {ps.paymentMode})
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="flex items-center gap-1">
                        <Link2 className="w-3.5 h-3.5 text-slate-400" />
                        <select
                          defaultValue=""
                          onChange={(e) =>
                            linkPaymentToSd(ps.allocationId, Number(e.target.value))
                          }
                          className="text-xs bg-slate-50 border border-slate-200 rounded-lg px-2 py-1.5 max-w-[260px]"
                        >
                          <option value="">Link to existing SD project...</option>
                          {sortedProjects.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.partyName} — {p.description} (Bal: {formatPKR(p.balance)})
                            </option>
                          ))}
                        </select>
                      </div>
                      <button
                        onClick={() => openNewSdModal(ps)}
                        className="px-2.5 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-semibold text-[11px] cursor-pointer whitespace-nowrap"
                      >
                        + Create SD Entry
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className="bg-white rounded-2xl ring-1 ring-slate-200/80 shadow-2xs overflow-hidden">
          <div className="overflow-x-auto max-h-[72vh]">
            {tab === "SD" ? (
              <table className="w-full text-left border-collapse text-xs">
                <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="py-3 px-4">Party & Project</th>
                    <th className="py-3 px-3">Month</th>
                    <th className="py-3 px-3 text-right">Amount</th>
                    <th className="py-3 px-3 text-right">Recovered</th>
                    <th className="py-3 px-3 text-right">Balance</th>
                    <th className="py-3 px-4 w-36">Progress</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {filteredSd.map((p) => {
                    const pct =
                      p.netAmount > 0
                        ? Math.min(100, Math.round((p.totalRecovered / p.netAmount) * 100))
                        : 100;
                    return (
                      <tr key={p.id} className="hover:bg-slate-50/80">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900">{p.partyName}</div>
                          <div className="text-[11px] text-slate-500">{p.description}</div>
                        </td>
                        <td className="py-3 px-3 text-slate-500">{p.startMonth || "—"}</td>
                        <td className="py-3 px-3 text-right font-medium text-slate-700">
                          {formatPKR(p.netAmount)}
                        </td>
                        <td className="py-3 px-3 text-right font-semibold text-emerald-700">
                          {formatPKR(p.totalRecovered)}
                        </td>
                        <td className="py-3 px-3 text-right font-bold text-slate-900">
                          {p.balance > 0 ? (
                            <span className="text-amber-700">{formatPKR(p.balance)}</span>
                          ) : (
                            <span className="text-emerald-600">Settled</span>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                            <div
                              style={{ width: `${pct}%` }}
                              className={`h-full rounded-full ${
                                pct >= 100 ? "bg-emerald-500" : "bg-indigo-500"
                              }`}
                            />
                          </div>
                          <div className="text-[10px] text-slate-400 mt-1 text-right">{pct}%</div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <table className="w-full text-left border-collapse text-xs">
                <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="py-3 px-4">Post Date</th>
                    <th className="py-3 px-3">Description</th>
                    <th className="py-3 px-3">Cheque #</th>
                    <th className="py-3 px-3 text-right">Debit</th>
                    <th className="py-3 px-3 text-right">Credit</th>
                    <th className="py-3 px-3 text-right">Balance</th>
                    <th className="py-3 px-3">Customer / Note</th>
                    <th className="py-3 px-4">Closing Talli</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {filteredBank.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-12 text-center text-slate-400">
                        No bank ledger rows yet. Upload your Bank Alfalah WhatsApp photo in Photo Intake & Audit.
                      </td>
                    </tr>
                  ) : (
                    filteredBank.map((b) => (
                      <tr key={b.id} className="hover:bg-slate-50/80">
                        <td className="py-2.5 px-4 font-medium text-slate-700">
                          {b.postDate.slice(0, 10)}
                        </td>
                        <td className="py-2.5 px-3 text-slate-800">{b.description}</td>
                        <td className="py-2.5 px-3 text-slate-500">{b.chequeNo || "—"}</td>
                        <td className="py-2.5 px-3 text-right text-rose-600 font-semibold">
                          {Number(b.debit) > 0 ? `-${formatPKR(b.debit, true)}` : "—"}
                        </td>
                        <td className="py-2.5 px-3 text-right text-emerald-700 font-semibold">
                          {Number(b.credit) > 0 ? formatPKR(b.credit, true) : "—"}
                        </td>
                        <td className="py-2.5 px-3 text-right font-bold text-slate-900">
                          {formatPKR(b.bankBalance, true)}
                        </td>
                        <td className="py-2.5 px-3 font-medium text-slate-700">
                          {b.customer?.name || b.note || b.txType}
                        </td>
                        <td className="py-2.5 px-4">
                          <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-semibold text-[11px]">
                            {formatFiscalMonth(b.fiscalMonth)}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>

      {/* Create New SD Project Modal */}
      {showNewSd && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateSd}
            className="bg-white rounded-2xl shadow-2xl ring-1 ring-slate-200 w-full max-w-md overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                {linkAllocId ? "Create SD Project & Link Payment" : "New SD Software Project"}
              </h3>
              <button
                type="button"
                onClick={() => setShowNewSd(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3.5 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Party / Customer</label>
                <input
                  type="text"
                  required
                  value={sdParty}
                  onChange={(e) => setSdParty(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Project Description</label>
                <input
                  type="text"
                  required
                  value={sdDesc}
                  onChange={(e) => setSdDesc(e.target.value)}
                  placeholder="e.g. Gate Management, Impulse ERP, Online Accounts"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Total Project Amount</label>
                  <input
                    type="number"
                    required
                    value={sdAmount}
                    onChange={(e) => setSdAmount(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Developer (optional)</label>
                  <input
                    type="text"
                    value={sdDev}
                    onChange={(e) => setSdDev(e.target.value)}
                    placeholder="e.g. Asim, Bilal"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white"
                  />
                </div>
              </div>
              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowNewSd(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold cursor-pointer"
                >
                  Save SD Project
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
}

export default function LedgersPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-slate-500">Loading Ledgers...</div>}>
      <LedgersContent />
    </Suspense>
  );
}
