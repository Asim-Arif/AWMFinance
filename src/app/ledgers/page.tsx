"use client";

import React, { useEffect, useState, useCallback, useMemo, Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Search,
  Landmark,
  Briefcase,
  Clock,
  Plus,
  X,
  Link2,
  ArrowDownLeft,
  ArrowUpRight,
  Code2,
  Wallet,
  ArrowUpDown,
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
  ReceiptText,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { formatFiscalMonth, formatPKR, getFiscalYear, roundPKR } from "@/lib/money";

interface BankCategoryPart {
  category: string;
  amount: number;
  inferred?: boolean;
}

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
  customerId: number | null;
  customer: { id: number; name: string } | null;
  note: string | null;
  reconcileStatus: string;
  isLinked: boolean;
  categories: BankCategoryPart[];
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

type BankScope = "MONTH" | "FY" | "ALL";
type BankCatFilter = "ALL" | "SLA" | "SOFTWARE" | "OTHER" | "DEBITS" | "UNCLASSIFIED";

const CATEGORY_META: Record<
  string,
  { label: string; badgeClass: string; dotClass: string }
> = {
  SLA: {
    label: "SLA",
    badgeClass: "bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200/80",
    dotClass: "bg-indigo-500",
  },
  SOFTWARE: {
    label: "Software",
    badgeClass: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/80",
    dotClass: "bg-emerald-500",
  },
  VISIT: {
    label: "Visit",
    badgeClass: "bg-amber-50 text-amber-800 ring-1 ring-amber-200/80",
    dotClass: "bg-amber-500",
  },
  MACHINE: {
    label: "Machine",
    badgeClass: "bg-orange-50 text-orange-800 ring-1 ring-orange-200/80",
    dotClass: "bg-orange-500",
  },
  OTHER: {
    label: "Other",
    badgeClass: "bg-amber-50 text-amber-800 ring-1 ring-amber-200/80",
    dotClass: "bg-amber-500",
  },
  BTC: {
    label: "BTC (To Cash)",
    badgeClass: "bg-sky-50 text-sky-700 ring-1 ring-sky-200/80",
    dotClass: "bg-sky-500",
  },
  RENT: {
    label: "Rent",
    badgeClass: "bg-rose-50 text-rose-700 ring-1 ring-rose-200/80",
    dotClass: "bg-rose-500",
  },
  DONATION: {
    label: "Donation",
    badgeClass: "bg-violet-50 text-violet-700 ring-1 ring-violet-200/80",
    dotClass: "bg-violet-500",
  },
  FEE: {
    label: "Bank Fee",
    badgeClass: "bg-slate-100 text-slate-600 ring-1 ring-slate-200",
    dotClass: "bg-slate-400",
  },
  RETURN: {
    label: "Returned Chq",
    badgeClass: "bg-red-50 text-red-700 ring-1 ring-red-200",
    dotClass: "bg-red-500",
  },
  UNCLASSIFIED: {
    label: "Unclassified",
    badgeClass: "bg-amber-50/70 text-amber-700 ring-1 ring-dashed ring-amber-300",
    dotClass: "bg-amber-400",
  },
};

function formatNiceDate(iso: string): string {
  const d = iso.slice(0, 10);
  const [y, m, day] = d.split("-");
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const mIdx = Number(m) - 1;
  if (mIdx >= 0 && mIdx < 12) return `${day} ${months[mIdx]}, ${y.slice(-2)}`;
  return d;
}

function LedgersContent() {
  const params = useSearchParams();
  const [month, setMonth] = useState(params.get("month") || "2026-10");
  const [tab, setTab] = useState<"SD" | "BANK">(
    params.get("tab")?.toUpperCase() === "SD" ? "SD" : "BANK"
  );
  const [sdFilter, setSdFilter] = useState<"ACTIVE" | "ALL">("ACTIVE");
  const [bankScope, setBankScope] = useState<BankScope>("FY");
  const [bankCatFilter, setBankCatFilter] = useState<BankCatFilter>("ALL");
  const [bankSort, setBankSort] = useState<"DESC" | "ASC">("DESC");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);

  const [bankTxs, setBankTxs] = useState<BankTx[]>([]);
  const [totalBankCount, setTotalBankCount] = useState(0);
  const [sdProjects, setSdProjects] = useState<SdProject[]>([]);
  const [pendingSoftware, setPendingSoftware] = useState<PendingSoftware[]>([]);

  // Create SD Project modal state
  const [showNewSd, setShowNewSd] = useState(false);
  const [sdParty, setSdParty] = useState("");
  const [sdDesc, setSdDesc] = useState("");
  const [sdAmount, setSdAmount] = useState("");
  const [sdDev, setSdDev] = useState("");
  const [linkAllocId, setLinkAllocId] = useState<number | null>(null);

  const fy = getFiscalYear(month);

  const loadLedgers = useCallback(() => {
    setLoading(true);
    const qs =
      bankScope === "MONTH"
        ? `scope=MONTH&month=${month}`
        : bankScope === "FY"
        ? `scope=FY&fy=${fy}`
        : `scope=ALL`;
    fetch(`/api/ledgers?${qs}`)
      .then((r) => r.json())
      .then((d) => {
        setBankTxs(d.bankTxs || []);
        setTotalBankCount(d.totalBankCount || (d.bankTxs || []).length);
        setSdProjects(d.sdProjects || []);
        setPendingSoftware(d.pendingSoftwarePayments || []);
      })
      .finally(() => setLoading(false));
  }, [bankScope, month, fy]);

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

  // Category matching helper
  const matchesCatFilter = useCallback((b: BankTx, filter: BankCatFilter): boolean => {
    if (filter === "ALL") return true;
    const cats = b.categories.map((c) => c.category);
    if (filter === "SLA") return cats.includes("SLA");
    if (filter === "SOFTWARE") return cats.includes("SOFTWARE");
    if (filter === "OTHER") return cats.some((c) => ["VISIT", "MACHINE", "OTHER"].includes(c));
    if (filter === "DEBITS")
      return b.debit > 0 || cats.some((c) => ["BTC", "RENT", "DONATION", "FEE", "RETURN"].includes(c));
    if (filter === "UNCLASSIFIED") return cats.includes("UNCLASSIFIED");
    return true;
  }, []);

  const bankCategoryCounts = useMemo(() => {
    const counts: Record<BankCatFilter, number> = {
      ALL: bankTxs.length,
      SLA: 0,
      SOFTWARE: 0,
      OTHER: 0,
      DEBITS: 0,
      UNCLASSIFIED: 0,
    };
    for (const b of bankTxs) {
      if (matchesCatFilter(b, "SLA")) counts.SLA++;
      if (matchesCatFilter(b, "SOFTWARE")) counts.SOFTWARE++;
      if (matchesCatFilter(b, "OTHER")) counts.OTHER++;
      if (matchesCatFilter(b, "DEBITS")) counts.DEBITS++;
      if (matchesCatFilter(b, "UNCLASSIFIED")) counts.UNCLASSIFIED++;
    }
    return counts;
  }, [bankTxs, matchesCatFilter]);

  const filteredBank = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = bankTxs.filter((b) => {
      if (!matchesCatFilter(b, bankCatFilter)) return false;
      if (!q) return true;
      const catText = b.categories.map((c) => (CATEGORY_META[c.category]?.label || c.category).toLowerCase()).join(" ");
      return (
        b.description.toLowerCase().includes(q) ||
        (b.customer?.name || "").toLowerCase().includes(q) ||
        (b.chequeNo || "").toLowerCase().includes(q) ||
        (b.note || "").toLowerCase().includes(q) ||
        catText.includes(q) ||
        formatFiscalMonth(b.fiscalMonth).toLowerCase().includes(q)
      );
    });
    if (bankSort === "ASC") {
      return [...list].reverse();
    }
    return list;
  }, [bankTxs, bankCatFilter, query, bankSort, matchesCatFilter]);

  // Bank KPI Metrics (calculated over filtered rows so KPIs always match what's on screen)
  const bankMetrics = useMemo(() => {
    let totalCredits = 0;
    let totalDebits = 0;
    let slaCredits = 0;
    let swCredits = 0;
    let otherCredits = 0;
    let swCount = 0;
    let btcDebits = 0;
    let otherDebits = 0;

    for (const b of filteredBank) {
      if (b.txType === "RETURN") continue;
      totalCredits += b.credit;
      totalDebits += b.debit;

      if (b.debit > 0) {
        if (b.txType === "BTC") btcDebits += b.debit;
        else otherDebits += b.debit;
      }

      if (b.credit > 0) {
        let hasSw = false;
        for (const c of b.categories) {
          if (c.category === "SLA") slaCredits += c.amount;
          else if (c.category === "SOFTWARE") {
            swCredits += c.amount;
            hasSw = true;
          } else {
            otherCredits += c.amount;
          }
        }
        if (hasSw) swCount++;
      }
    }

    // Latest running balance from the full scope (newest tx)
    const latestBalance = bankTxs.length > 0 ? bankTxs[0].bankBalance : 0;

    return {
      totalCredits: roundPKR(totalCredits),
      totalDebits: roundPKR(totalDebits),
      netFlow: roundPKR(totalCredits - totalDebits),
      slaCredits: roundPKR(slaCredits),
      swCredits: roundPKR(swCredits),
      swDonation: roundPKR(swCredits * 0.1),
      swCount,
      otherCredits: roundPKR(otherCredits),
      btcDebits: roundPKR(btcDebits),
      otherDebits: roundPKR(otherDebits),
      latestBalance: roundPKR(latestBalance),
    };
  }, [filteredBank, bankTxs]);

  const filteredSd = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sdProjects.filter((p) => {
      if (sdFilter === "ACTIVE" && p.balance <= 0) return false;
      if (
        q &&
        !p.partyName.toLowerCase().includes(q) &&
        !p.description.toLowerCase().includes(q) &&
        !(p.developer || "").toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [sdProjects, sdFilter, query]);

  const sdMetrics = useMemo(() => {
    const totalAmount = roundPKR(filteredSd.reduce((s, p) => s + p.netAmount, 0));
    const totalRecovered = roundPKR(filteredSd.reduce((s, p) => s + p.totalRecovered, 0));
    const totalBalance = roundPKR(filteredSd.reduce((s, p) => s + Math.max(0, p.balance), 0));
    const openCount = sdProjects.filter((p) => p.balance > 0).length;
    const pendingSum = roundPKR(pendingSoftware.reduce((s, p) => s + p.amount, 0));
    const pct = totalAmount > 0 ? Math.min(100, Math.round((totalRecovered / totalAmount) * 100)) : 0;
    return { totalAmount, totalRecovered, totalBalance, openCount, pendingSum, pct };
  }, [filteredSd, sdProjects, pendingSoftware]);

  const scopeLabel =
    bankScope === "MONTH"
      ? formatFiscalMonth(month)
      : bankScope === "FY"
      ? `FY ${fy}`
      : "All Time";

  return (
    <AppShell
      month={month}
      onMonthChange={setMonth}
      title="Bank & SD Ledgers"
      subtitle="Bank Alfalah Statement (SLA vs. Software Tagging) & Software Development Receivables"
      actions={
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder={
                tab === "BANK"
                  ? "Search party, SLA, Software, cheque #..."
                  : "Search party, project, developer..."
              }
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="pl-8 pr-7 py-1.5 rounded-xl bg-white border border-slate-200 text-xs w-64 focus:outline-none focus:ring-2 focus:ring-indigo-200"
            />
            {query && (
              <button
                onClick={() => setQuery("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                title="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          {tab === "SD" && (
            <button
              onClick={() => openNewSdModal()}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-xs cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              New SD Project
            </button>
          )}
        </div>
      }
    >
      <div className="space-y-5">
        {/* Primary Tab Switcher + Scope / Filter Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 bg-white p-1 rounded-xl ring-1 ring-slate-200/80 shadow-2xs">
            <button
              onClick={() => setTab("BANK")}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                tab === "BANK"
                  ? "bg-indigo-600 text-white shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Landmark className="w-3.5 h-3.5" />
              Bank Ledger
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums ${
                  tab === "BANK"
                    ? "bg-white/20 text-white"
                    : "bg-slate-100 text-slate-600"
                }`}
              >
                {bankTxs.length}
              </span>
            </button>
            <button
              onClick={() => setTab("SD")}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                tab === "SD"
                  ? "bg-indigo-600 text-white shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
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
          </div>

          {tab === "BANK" ? (
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 bg-white p-1 rounded-xl ring-1 ring-slate-200/80 text-xs">
                <button
                  onClick={() => setBankScope("MONTH")}
                  className={`px-3 py-1.5 rounded-lg font-semibold transition-all cursor-pointer ${
                    bankScope === "MONTH"
                      ? "bg-slate-900 text-white"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {formatFiscalMonth(month)}
                </button>
                <button
                  onClick={() => setBankScope("FY")}
                  className={`px-3 py-1.5 rounded-lg font-semibold transition-all cursor-pointer ${
                    bankScope === "FY"
                      ? "bg-slate-900 text-white"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  Full FY {fy}
                </button>
                <button
                  onClick={() => setBankScope("ALL")}
                  className={`px-3 py-1.5 rounded-lg font-semibold transition-all cursor-pointer ${
                    bankScope === "ALL"
                      ? "bg-slate-900 text-white"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  All ({totalBankCount})
                </button>
              </div>
              <button
                onClick={() => setBankSort((s) => (s === "DESC" ? "ASC" : "DESC"))}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-700 ring-1 ring-slate-200/80 text-xs font-semibold cursor-pointer"
                title="Toggle chronological order"
              >
                <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" />
                {bankSort === "DESC" ? "Newest First" : "Chronological"}
              </button>
            </div>
          ) : (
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

        {/* Executive KPI Strip */}
        {tab === "BANK" ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white rounded-2xl p-4 ring-1 ring-slate-200/80 shadow-2xs">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Bank Credits ({scopeLabel})
                </span>
                <span className="p-1.5 rounded-lg bg-emerald-50 text-emerald-600">
                  <ArrowDownLeft className="w-4 h-4" />
                </span>
              </div>
              <div className="mt-2 text-xl font-bold text-slate-900 tabular-nums">
                Rs. {formatPKR(bankMetrics.totalCredits)}
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 tabular-nums">
                <span className="text-indigo-700 font-semibold">
                  SLA: {formatPKR(bankMetrics.slaCredits)}
                </span>
                <span>•</span>
                <span className="text-emerald-700 font-semibold">
                  SW: {formatPKR(bankMetrics.swCredits)}
                </span>
              </div>
            </div>

            <div className="bg-white rounded-2xl p-4 ring-1 ring-slate-200/80 shadow-2xs">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Software in Bank
                </span>
                <span className="p-1.5 rounded-lg bg-indigo-50 text-indigo-600">
                  <Code2 className="w-4 h-4" />
                </span>
              </div>
              <div className="mt-2 text-xl font-bold text-emerald-700 tabular-nums">
                Rs. {formatPKR(bankMetrics.swCredits)}
              </div>
              <div className="mt-1.5 text-[11px] text-slate-500 tabular-nums">
                {bankMetrics.swCount} deposit{bankMetrics.swCount === 1 ? "" : "s"} • 10% Donation:{" "}
                <span className="font-semibold text-violet-700">
                  {formatPKR(bankMetrics.swDonation)}
                </span>
              </div>
            </div>

            <div className="bg-white rounded-2xl p-4 ring-1 ring-slate-200/80 shadow-2xs">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Bank Debits &amp; BTC
                </span>
                <span className="p-1.5 rounded-lg bg-rose-50 text-rose-600">
                  <ArrowUpRight className="w-4 h-4" />
                </span>
              </div>
              <div className="mt-2 text-xl font-bold text-rose-600 tabular-nums">
                Rs. {formatPKR(bankMetrics.totalDebits)}
              </div>
              <div className="mt-1.5 text-[11px] text-slate-500 tabular-nums">
                BTC: <span className="font-semibold text-sky-700">{formatPKR(bankMetrics.btcDebits)}</span> • Other:{" "}
                <span className="font-semibold text-slate-700">{formatPKR(bankMetrics.otherDebits)}</span>
              </div>
            </div>

            <div className="bg-slate-900 text-white rounded-2xl p-4 shadow-sm">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Latest Bank Balance
                </span>
                <span className="p-1.5 rounded-lg bg-white/10 text-indigo-300">
                  <Wallet className="w-4 h-4" />
                </span>
              </div>
              <div className="mt-2 text-xl font-bold tabular-nums">
                Rs. {formatPKR(bankMetrics.latestBalance, true)}
              </div>
              <div className="mt-1.5 text-[11px] text-slate-300 tabular-nums">
                Filtered Net:{" "}
                <span
                  className={`font-semibold ${
                    bankMetrics.netFlow >= 0 ? "text-emerald-400" : "text-rose-400"
                  }`}
                >
                  {bankMetrics.netFlow >= 0 ? "+" : ""}
                  {formatPKR(bankMetrics.netFlow)}
                </span>{" "}
                • {filteredBank.length} rows
              </div>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white rounded-2xl p-4 ring-1 ring-slate-200/80 shadow-2xs">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  SD Portfolio ({sdFilter === "ACTIVE" ? "Open" : "All"})
                </span>
                <span className="p-1.5 rounded-lg bg-indigo-50 text-indigo-600">
                  <Briefcase className="w-4 h-4" />
                </span>
              </div>
              <div className="mt-2 text-xl font-bold text-slate-900 tabular-nums">
                Rs. {formatPKR(sdMetrics.totalAmount)}
              </div>
              <div className="mt-1.5 text-[11px] text-slate-500">
                {filteredSd.length} project{filteredSd.length === 1 ? "" : "s"} displayed
              </div>
            </div>

            <div className="bg-white rounded-2xl p-4 ring-1 ring-slate-200/80 shadow-2xs">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Recovered to Date
                </span>
                <span className="p-1.5 rounded-lg bg-emerald-50 text-emerald-600">
                  <CheckCircle2 className="w-4 h-4" />
                </span>
              </div>
              <div className="mt-2 text-xl font-bold text-emerald-700 tabular-nums">
                Rs. {formatPKR(sdMetrics.totalRecovered)}
              </div>
              <div className="mt-2 flex items-center gap-2">
                <div className="flex-1 h-1.5 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    style={{ width: `${sdMetrics.pct}%` }}
                    className="h-full rounded-full bg-emerald-500"
                  />
                </div>
                <span className="text-[11px] font-semibold text-slate-600 tabular-nums">
                  {sdMetrics.pct}%
                </span>
              </div>
            </div>

            <div className="bg-white rounded-2xl p-4 ring-1 ring-slate-200/80 shadow-2xs">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Unlinked SW Payments
                </span>
                <span className="p-1.5 rounded-lg bg-amber-50 text-amber-600">
                  <Clock className="w-4 h-4" />
                </span>
              </div>
              <div className="mt-2 text-xl font-bold text-amber-700 tabular-nums">
                Rs. {formatPKR(sdMetrics.pendingSum)}
              </div>
              <div className="mt-1.5 text-[11px] text-slate-500">
                {pendingSoftware.length} payment{pendingSoftware.length === 1 ? "" : "s"} awaiting SD link
              </div>
            </div>

            <div className="bg-slate-900 text-white rounded-2xl p-4 shadow-sm">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Open SD Receivables
                </span>
                <span className="p-1.5 rounded-lg bg-white/10 text-amber-300">
                  <ReceiptText className="w-4 h-4" />
                </span>
              </div>
              <div className="mt-2 text-xl font-bold tabular-nums">
                Rs. {formatPKR(sdMetrics.totalBalance)}
              </div>
              <div className="mt-1.5 text-[11px] text-slate-300">
                Across {sdMetrics.openCount} open project{sdMetrics.openCount === 1 ? "" : "s"}
              </div>
            </div>
          </div>
        )}

        {/* Bank Category Quick-Filter Pills */}
        {tab === "BANK" && (
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { key: "ALL", label: "All Entries", dot: "bg-slate-400" },
                { key: "SLA", label: "SLA", dot: "bg-indigo-500" },
                { key: "SOFTWARE", label: "Software", dot: "bg-emerald-500" },
                { key: "OTHER", label: "Visits / Other", dot: "bg-amber-500" },
                { key: "DEBITS", label: "BTC & Debits", dot: "bg-rose-500" },
                ...(bankCategoryCounts.UNCLASSIFIED > 0
                  ? [{ key: "UNCLASSIFIED" as BankCatFilter, label: "Unclassified", dot: "bg-amber-400" }]
                  : []),
              ] as Array<{ key: BankCatFilter; label: string; dot: string }>
            ).map((pill) => {
              const active = bankCatFilter === pill.key;
              return (
                <button
                  key={pill.key}
                  onClick={() => setBankCatFilter(pill.key)}
                  className={`flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                    active
                      ? "bg-slate-900 text-white shadow-2xs"
                      : "bg-white text-slate-600 ring-1 ring-slate-200/80 hover:bg-slate-50"
                  }`}
                >
                  <span className={`w-2 h-2 rounded-full ${pill.dot}`} />
                  {pill.label}
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold tabular-nums ${
                      active ? "bg-white/20 text-white" : "bg-slate-100 text-slate-500"
                    }`}
                  >
                    {bankCategoryCounts[pill.key]}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* Pending Software Payments Waiting for SD Linking */}
        {tab === "SD" && pendingSoftware.length > 0 && (
          <div className="bg-amber-50/70 rounded-2xl ring-1 ring-amber-200/80 p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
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

        {/* Main Ledger Card */}
        <div className="bg-white rounded-2xl ring-1 ring-slate-200/80 shadow-2xs overflow-hidden">
          <div className="overflow-x-auto max-h-[68vh]">
            {loading ? (
              <div className="p-12 text-center text-xs text-slate-400 animate-pulse">
                Loading {tab === "BANK" ? "Bank Statement" : "SD Projects"}...
              </div>
            ) : tab === "SD" ? (
              <table className="w-full text-left border-collapse text-xs">
                <thead className="sticky top-0 z-10 bg-slate-50/95 backdrop-blur-xs border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="py-3 px-4">Party &amp; Project</th>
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
                      <tr key={p.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900">{p.partyName}</div>
                          <div className="text-[11px] text-slate-500">
                            {p.description}
                            {p.developer ? ` • ${p.developer}` : ""}
                          </div>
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
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[11px] font-semibold">
                              Settled
                            </span>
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
                <thead className="sticky top-0 z-10 bg-slate-50/95 backdrop-blur-xs border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="py-3 px-4 w-32">Date / Talli</th>
                    <th className="py-3 px-3">Party &amp; Bank Details</th>
                    <th className="py-3 px-3 w-44">Type / Category</th>
                    <th className="py-3 px-3 text-right w-28">Debit</th>
                    <th className="py-3 px-3 text-right w-28">Credit</th>
                    <th className="py-3 px-3 text-right w-32">Balance</th>
                    <th className="py-3 px-4 text-right w-24">Audit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {filteredBank.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-14 text-center text-slate-400">
                        No bank transactions match the current filter.
                      </td>
                    </tr>
                  ) : (
                    filteredBank.map((b) => {
                      const postMonth = b.postDate.slice(0, 7);
                      const isCrossMonthTalli = postMonth !== b.fiscalMonth;
                      const isSoftware = b.categories.some((c) => c.category === "SOFTWARE");
                      const isUnclassified = b.categories.some((c) => c.category === "UNCLASSIFIED");
                      const isMultiSplit = b.categories.length > 1;

                      return (
                        <tr
                          key={b.id}
                          className={`transition-colors hover:bg-slate-50/90 ${
                            isSoftware
                              ? "bg-emerald-50/25"
                              : b.txType === "RETURN"
                              ? "bg-rose-50/35"
                              : ""
                          }`}
                        >
                          {/* Date & Talli Month */}
                          <td className="py-3 px-4 align-top whitespace-nowrap">
                            <div className="font-semibold text-slate-800">
                              {formatNiceDate(b.postDate)}
                            </div>
                            <div className="mt-1">
                              <span
                                className={`inline-block px-1.5 py-0.5 rounded-md text-[10px] font-semibold ${
                                  isCrossMonthTalli
                                    ? "bg-indigo-100 text-indigo-700 ring-1 ring-indigo-200"
                                    : "bg-slate-100 text-slate-500"
                                }`}
                                title={
                                  isCrossMonthTalli
                                    ? `Cross-month Talli: cleared on ${b.postDate.slice(0, 10)}, closed in ${formatFiscalMonth(b.fiscalMonth)}`
                                    : `Closing Talli: ${formatFiscalMonth(b.fiscalMonth)}`
                                }
                              >
                                {formatFiscalMonth(b.fiscalMonth)}
                              </span>
                            </div>
                          </td>

                          {/* Party & Bank Description + Cheque # */}
                          <td className="py-3 px-3 align-top">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {b.customer ? (
                                <Link
                                  href={`/customers?customerId=${b.customer.id}&month=${b.fiscalMonth}`}
                                  className="font-bold text-slate-900 hover:text-indigo-600 inline-flex items-center gap-1 group"
                                >
                                  {b.customer.name}
                                  <ExternalLink className="w-3 h-3 text-slate-300 group-hover:text-indigo-500" />
                                </Link>
                              ) : (
                                <span className="font-semibold text-slate-700">
                                  {b.note || b.txType}
                                </span>
                              )}
                              {b.chequeNo && (
                                <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-mono text-[10px] font-medium">
                                  #{b.chequeNo}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                              {b.description}
                              {b.customer && b.note ? (
                                <span className="text-slate-400"> • {b.note}</span>
                              ) : null}
                            </div>
                          </td>

                          {/* Category Pills: SLA / Software / Visit / BTC / etc. */}
                          <td className="py-3 px-3 align-top">
                            <div className="flex flex-wrap items-center gap-1">
                              {b.categories.map((part, idx) => {
                                const meta = CATEGORY_META[part.category] || {
                                  label: part.category,
                                  badgeClass: "bg-slate-100 text-slate-700",
                                  dotClass: "bg-slate-400",
                                };
                                if (part.category === "UNCLASSIFIED") {
                                  return (
                                    <Link
                                      key={idx}
                                      href={`/reconcile?month=${b.fiscalMonth}`}
                                      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold hover:opacity-80 ${meta.badgeClass}`}
                                      title="Classify this bank deposit in Photo Intake & Audit"
                                    >
                                      <span className={`w-1.5 h-1.5 rounded-full ${meta.dotClass}`} />
                                      {meta.label}
                                    </Link>
                                  );
                                }
                                return (
                                  <span
                                    key={idx}
                                    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${meta.badgeClass}`}
                                    title={
                                      part.inferred
                                        ? `Matched from ${formatFiscalMonth(b.fiscalMonth)} records`
                                        : "Directly linked to receipt allocation"
                                    }
                                  >
                                    <span className={`w-1.5 h-1.5 rounded-full ${meta.dotClass}`} />
                                    {meta.label}
                                  </span>
                                );
                              })}
                            </div>
                            {isMultiSplit && (
                              <div className="text-[10px] text-slate-500 mt-1 tabular-nums">
                                {b.categories
                                  .map(
                                    (c) =>
                                      `${CATEGORY_META[c.category]?.label || c.category}: ${formatPKR(c.amount)}`
                                  )
                                  .join(" • ")}
                              </div>
                            )}
                          </td>

                          {/* Debit */}
                          <td className="py-3 px-3 align-top text-right whitespace-nowrap">
                            {b.debit > 0 ? (
                              <span className="font-semibold text-rose-600">
                                −{formatPKR(b.debit, true)}
                              </span>
                            ) : (
                              <span className="text-slate-300">—</span>
                            )}
                          </td>

                          {/* Credit */}
                          <td className="py-3 px-3 align-top text-right whitespace-nowrap">
                            {b.credit > 0 ? (
                              <span className="font-bold text-emerald-700">
                                +{formatPKR(b.credit, true)}
                              </span>
                            ) : (
                              <span className="text-slate-300">—</span>
                            )}
                          </td>

                          {/* Running Balance */}
                          <td className="py-3 px-3 align-top text-right font-bold text-slate-900 whitespace-nowrap">
                            {formatPKR(b.bankBalance, true)}
                          </td>

                          {/* Audit Status */}
                          <td className="py-3 px-4 align-top text-right whitespace-nowrap">
                            {b.reconcileStatus === "MATCHED" && !isUnclassified ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-semibold">
                                <CheckCircle2 className="w-3 h-3" />
                                Verified
                              </span>
                            ) : (
                              <Link
                                href={`/reconcile?month=${b.fiscalMonth}`}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 hover:bg-amber-100 text-amber-800 text-[10px] font-semibold"
                              >
                                <AlertTriangle className="w-3 h-3" />
                                Review
                              </Link>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
                {filteredBank.length > 0 && (
                  <tfoot className="sticky bottom-0 z-10 bg-slate-900 text-white text-xs font-bold tabular-nums">
                    <tr>
                      <td colSpan={3} className="py-3 px-4">
                        Total ({filteredBank.length} transactions • {scopeLabel})
                      </td>
                      <td className="py-3 px-3 text-right text-rose-300">
                        {bankMetrics.totalDebits > 0
                          ? `−${formatPKR(bankMetrics.totalDebits, true)}`
                          : "—"}
                      </td>
                      <td className="py-3 px-3 text-right text-emerald-300">
                        {bankMetrics.totalCredits > 0
                          ? `+${formatPKR(bankMetrics.totalCredits, true)}`
                          : "—"}
                      </td>
                      <td className="py-3 px-3 text-right text-indigo-200">
                        Net: {bankMetrics.netFlow >= 0 ? "+" : ""}
                        {formatPKR(bankMetrics.netFlow)}
                      </td>
                      <td className="py-3 px-4" />
                    </tr>
                  </tfoot>
                )}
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
