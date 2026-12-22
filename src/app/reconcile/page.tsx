"use client";

import React, { useEffect, useState, useCallback, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import {
  UploadCloud,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Eye,
  ZoomIn,
  ZoomOut,
  RotateCw,
  Sparkles,
  Filter,
  Trash2,
  Lock,
  Unlock,
  MessageSquareText,
  Scissors,
  X,
  Plus,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { formatFiscalMonth, formatPKR, getPreviousMonth, roundPKR } from "@/lib/money";

interface UploadBatch {
  id: number;
  fiscalMonth: string;
  sourceType: string;
  fileName: string;
  imageDataUrl: string | null;
  mathVerified: boolean;
  mathSummary: string | null;
}

interface Customer {
  id: number;
  name: string;
  defaultSlaRate: number;
}

interface BankTx {
  id: number;
  uploadBatchId: number | null;
  postDate: string;
  description: string;
  chequeNo: string | null;
  debit: number;
  credit: number;
  bankBalance: number;
  txType: string;
  fiscalMonth: string;
  customerId: number | null;
  customer: Customer | null;
  note: string | null;
  reconcileStatus: string;
  anomalyReason: string | null;
  isAudited?: boolean;
  incomeReceipts?: Array<{ id: number; allocations?: Array<{ id: number; category: string }> }>;
}

interface IncomeReceipt {
  id: number;
  uploadBatchId: number | null;
  receiptDate: string;
  rawCustomerName: string;
  customerId: number | null;
  customer: Customer | null;
  paymentMode: string;
  chequeNo: string | null;
  totalAmount: number;
  rawCollectedBy: string | null;
  rawGivenTo: string | null;
  isPostedOnSheet: boolean;
  linkedBankTxId: number | null;
  reconcileStatus: string;
  anomalyReason: string | null;
  isAudited?: boolean;
  confidence: number;
  allocations: Array<{ id: number; category: string; amount: number; coverageMonth: string }>;
}

interface ExpenseEntry {
  id: number;
  uploadBatchId: number | null;
  expenseDate: string;
  category: string;
  description: string;
  amount: number;
  rawPaidBy: string | null;
  reconcileStatus: string;
  anomalyReason: string | null;
  isAudited?: boolean;
  confidence: number;
}

function ReconcileContent() {
  const params = useSearchParams();
  const [month, setMonth] = useState(params.get("month") || "2026-10");
  const [batches, setBatches] = useState<UploadBatch[]>([]);
  const [bankTxs, setBankTxs] = useState<BankTx[]>([]);
  const [receipts, setReceipts] = useState<IncomeReceipt[]>([]);
  const [expenses, setExpenses] = useState<ExpenseEntry[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [isLocked, setIsLocked] = useState(false);
  const [activeTab, setActiveTab] = useState<"INCOME" | "BANK" | "EXPENSE">("INCOME");
  const [incomeCatFilter, setIncomeCatFilter] = useState<"ALL" | "SOFTWARE" | "SLA" | "OTHER">("ALL");
  const [incomeModeFilter, setIncomeModeFilter] = useState<"ALL" | "CASH" | "BANK">("ALL");
  const [onlyAnomalies, setOnlyAnomalies] = useState(false);
  const [hideAudited, setHideAudited] = useState(false);
  const [lockedMonths, setLockedMonths] = useState<string[]>([]);

  // Photo viewer state
  const [selectedBatchId, setSelectedBatchId] = useState<number | null>(null);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);

  // Upload & WhatsApp note status
  const [uploading, setUploading] = useState(false);
  const [uploadMsg, setUploadMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noteText, setNoteText] = useState("");
  const [parsingNote, setParsingNote] = useState(false);

  // Split / Multi-Month Spread Modal state
  const [splitReceipt, setSplitReceipt] = useState<IncomeReceipt | null>(null);
  const [splitNewSla, setSplitNewSla] = useState<string>("");
  const [splitLines, setSplitLines] = useState<
    Array<{ category: string; amount: number; coverageMonth: string }>
  >([]);

  // Manual Entry Modal state (off-sheet Income or Expense)
  const [showManualModal, setShowManualModal] = useState(false);
  const [manualKind, setManualKind] = useState<"INCOME" | "EXPENSE">("EXPENSE");
  const [manDate, setManDate] = useState(`${month}-15`);
  const [manCustomerId, setManCustomerId] = useState("");
  const [manRawCustomer, setManRawCustomer] = useState("");
  const [manCategory, setManCategory] = useState("OFFICE");
  const [manMode, setManMode] = useState("CASH");
  const [manChq, setManChq] = useState("");
  const [manDesc, setManDesc] = useState("");
  const [manAmount, setManAmount] = useState("");
  const [manSaving, setManSaving] = useState(false);

  async function handleManualSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!manAmount || Number(manAmount) <= 0) return;

    const amt = Number(manAmount);
    if (manualKind === "INCOME") {
      const selectedCust = manCustomerId
        ? customers.find((c) => c.id === Number(manCustomerId))
        : null;
      const targetName = (selectedCust?.name || manRawCustomer || "").trim().toLowerCase();
      const dupIncome = receipts.find((r) => {
        if (Math.abs(Number(r.totalAmount) - amt) >= 0.01) return false;
        if (manCustomerId && r.customerId === Number(manCustomerId)) return true;
        const existingName = (r.customer?.name || r.rawCustomerName || "").trim().toLowerCase();
        return Boolean(targetName) && existingName === targetName;
      });
      if (dupIncome) {
        const displayName = dupIncome.customer?.name || dupIncome.rawCustomerName;
        const ok = window.confirm(
          `Duplicate Warning: An income entry for "${displayName}" of Rs. ${formatPKR(amt)} already exists in ${formatFiscalMonth(month)} (${dupIncome.receiptDate.slice(0, 10)}, ${dupIncome.paymentMode}).\n\nAre you sure you want to add another entry?`
        );
        if (!ok) return;
      }
    } else {
      const targetDesc = manDesc.trim().toLowerCase();
      const dupExpense = expenses.find(
        (ex) =>
          Math.abs(Number(ex.amount) - amt) < 0.01 &&
          Boolean(targetDesc) &&
          ex.description.trim().toLowerCase() === targetDesc
      );
      if (dupExpense) {
        const ok = window.confirm(
          `Duplicate Warning: An expense "${dupExpense.description}" of Rs. ${formatPKR(amt)} already exists in ${formatFiscalMonth(month)} (${dupExpense.expenseDate.slice(0, 10)}).\n\nAre you sure you want to add another entry?`
        );
        if (!ok) return;
      }
    }

    setManSaving(true);
    try {
      if (manualKind === "INCOME") {
        await patchReconcile({
          action: "ADD_MANUAL_INCOME",
          receiptDate: manDate,
          customerId: manCustomerId ? Number(manCustomerId) : null,
          rawCustomerName: manRawCustomer,
          category: manCategory,
          paymentMode: manMode,
          chequeNo: manChq || null,
          amount: Number(manAmount),
          notes: manDesc || "Manual Entry",
        });
        setActiveTab("INCOME");
      } else {
        await patchReconcile({
          action: "ADD_MANUAL_EXPENSE",
          expenseDate: manDate,
          category: manCategory,
          description: manDesc,
          amount: Number(manAmount),
          paymentMode: manMode,
        });
        setActiveTab("EXPENSE");
      }
      setShowManualModal(false);
      setManAmount("");
      setManDesc("");
      setManChq("");
    } finally {
      setManSaving(false);
    }
  }

  function openSplitModal(r: IncomeReceipt) {
    setSplitReceipt(r);
    setSplitNewSla(
      r.customer && Number(r.customer.defaultSlaRate) > 0
        ? String(Number(r.customer.defaultSlaRate))
        : ""
    );
    setSplitLines(
      r.allocations.length > 0
        ? r.allocations.map((a) => ({
            category: a.category,
            amount: Number(a.amount),
            coverageMonth: a.coverageMonth,
          }))
        : [{ category: "SLA", amount: Number(r.totalAmount), coverageMonth: month }]
    );
  }

  function applyMonthsPreset(count: number) {
    if (!splitReceipt) return;
    const total = Number(splitReceipt.totalAmount);
    const perMonth = roundPKR(total / count);
    const monthsList: string[] = [];
    let cur = month;
    for (let i = 0; i < count; i++) {
      monthsList.unshift(cur);
      cur = getPreviousMonth(cur);
    }
    const lines = monthsList.map((m, i) => ({
      category: "SLA",
      amount: i === count - 1 ? roundPKR(total - perMonth * (count - 1)) : perMonth,
      coverageMonth: m,
    }));
    setSplitLines(lines);
    setSplitNewSla(String(perMonth));
  }

  function applySlaSoftwarePreset() {
    if (!splitReceipt) return;
    const total = Number(splitReceipt.totalAmount);
    const sla = Number(splitNewSla) || Number(splitReceipt.customer?.defaultSlaRate) || 0;
    const sw = Math.max(0, roundPKR(total - sla));
    setSplitLines([
      { category: "SLA", amount: sla, coverageMonth: month },
      { category: "SOFTWARE", amount: sw, coverageMonth: month },
    ]);
  }

  const loadData = useCallback(async () => {
    const res = await fetch(`/api/reconcile?month=${month}`);
    const data = await res.json();
    setBatches(data.batches || []);
    setBankTxs(data.bankTxs || []);
    setReceipts(data.receipts || []);
    setExpenses(data.expenses || []);
    setCustomers(data.customers || []);
    setIsLocked(Boolean(data.summary?.isLocked));
    setLockedMonths(data.lockedMonths || []);
    if (!selectedBatchId && data.batches?.length > 0) {
      setSelectedBatchId(data.batches[0].id);
    }
  }, [month, selectedBatchId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function handleFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    setUploading(true);
    setErrorMsg(null);
    setUploadMsg(null);
    const messages: string[] = [];

    for (const file of Array.from(files)) {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("fiscalMonth", month);
      const res = await fetch("/api/upload", { method: "POST", body: fd });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error || `Failed to process ${file.name}`);
      } else {
        messages.push(
          `${file.name} → ${json.sourceType.replace("_PHOTO", "")}: ${json.insertedCount} rows (${json.mathSummary})`
        );
        setSelectedBatchId(json.batchId);
      }
    }

    if (messages.length > 0) setUploadMsg(messages.join(" | "));
    setUploading(false);
    await loadData();
  }

  async function handleWhatsAppNote(e: React.FormEvent) {
    e.preventDefault();
    if (!noteText.trim()) return;
    setParsingNote(true);
    setErrorMsg(null);
    setUploadMsg(null);
    try {
      const res = await fetch("/api/whatsapp-note", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: noteText, fiscalMonth: month }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error || "Failed to parse WhatsApp note");
      } else {
        setUploadMsg(`WhatsApp Note Applied: ${json.summary}`);
        setNoteText("");
        await loadData();
      }
    } finally {
      setParsingNote(false);
    }
  }

  async function patchReconcile(payload: Record<string, unknown>): Promise<boolean> {
    setErrorMsg(null);
    const res = await fetch("/api/reconcile", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...payload, fiscalMonth: month }),
    });
    if (!res.ok) {
      try {
        const errJson = await res.json();
        setErrorMsg(errJson?.error || "Action failed. Please try again.");
      } catch {
        setErrorMsg("Action failed. Please try again.");
      }
      await loadData();
      return false;
    }
    await loadData();
    return true;
  }

  async function toggleAudited(
    itemType: "INCOME" | "BANK" | "EXPENSE",
    id: number,
    nextVal: boolean
  ) {
    setErrorMsg(null);
    if (itemType === "INCOME") {
      setReceipts((prev) => prev.map((r) => (r.id === id ? { ...r, isAudited: nextVal } : r)));
    } else if (itemType === "BANK") {
      setBankTxs((prev) => prev.map((b) => (b.id === id ? { ...b, isAudited: nextVal } : b)));
    } else {
      setExpenses((prev) => prev.map((e) => (e.id === id ? { ...e, isAudited: nextVal } : e)));
    }
    const res = await fetch("/api/reconcile", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "TOGGLE_AUDITED",
        itemType,
        id,
        isAudited: nextVal,
        fiscalMonth: month,
      }),
    });
    if (!res.ok) {
      try {
        const errJson = await res.json();
        setErrorMsg(errJson?.error || "Failed to update Audited status.");
      } catch {
        setErrorMsg("Failed to update Audited status.");
      }
      await loadData();
    }
  }

  function getCategoryAmount(
    r: IncomeReceipt,
    cat: "ALL" | "SOFTWARE" | "SLA" | "OTHER"
  ): number {
    if (cat === "ALL") return Number(r.totalAmount);
    if (!r.allocations || r.allocations.length === 0) {
      return cat === "SLA" ? Number(r.totalAmount) : 0;
    }
    if (cat === "SOFTWARE") {
      return roundPKR(
        r.allocations
          .filter((a) => a.category === "SOFTWARE")
          .reduce((s, a) => s + Number(a.amount), 0)
      );
    }
    if (cat === "SLA") {
      return roundPKR(
        r.allocations
          .filter((a) => a.category === "SLA" || a.category === "MR")
          .reduce((s, a) => s + Number(a.amount), 0)
      );
    }
    return roundPKR(
      r.allocations
        .filter((a) => a.category !== "SLA" && a.category !== "MR" && a.category !== "SOFTWARE")
        .reduce((s, a) => s + Number(a.amount), 0)
    );
  }

  function matchesMode(r: IncomeReceipt, mode: "ALL" | "CASH" | "BANK"): boolean {
    if (mode === "ALL") return true;
    if (mode === "CASH") return r.paymentMode === "CASH";
    return r.paymentMode !== "CASH";
  }

  const activeBatch = batches.find((b) => b.id === selectedBatchId) || batches[0] || null;
  const baseReceipts = onlyAnomalies
    ? receipts.filter((r) => r.reconcileStatus !== "MATCHED")
    : receipts;

  const incomeCounts = {
    ALL: baseReceipts.length,
    SOFTWARE: baseReceipts.filter((r) => getCategoryAmount(r, "SOFTWARE") > 0).length,
    SLA: baseReceipts.filter((r) => getCategoryAmount(r, "SLA") > 0).length,
    OTHER: baseReceipts.filter((r) => getCategoryAmount(r, "OTHER") > 0).length,
  };

  const catScopedReceipts =
    incomeCatFilter === "ALL"
      ? baseReceipts
      : baseReceipts.filter((r) => getCategoryAmount(r, incomeCatFilter) > 0);

  const cashRows = catScopedReceipts.filter((r) => r.paymentMode === "CASH");
  const bankModeRows = catScopedReceipts.filter((r) => r.paymentMode !== "CASH");
  const incomeAuditStats = {
    totalAmt: roundPKR(
      catScopedReceipts.reduce((s, r) => s + getCategoryAmount(r, incomeCatFilter), 0)
    ),
    totalCount: catScopedReceipts.length,
    cashAmt: roundPKR(
      cashRows.reduce((s, r) => s + getCategoryAmount(r, incomeCatFilter), 0)
    ),
    cashCount: cashRows.length,
    bankAmt: roundPKR(
      bankModeRows.reduce((s, r) => s + getCategoryAmount(r, incomeCatFilter), 0)
    ),
    bankCount: bankModeRows.length,
    chequeAmt: roundPKR(
      bankModeRows
        .filter((r) => r.paymentMode === "CHEQUE")
        .reduce((s, r) => s + getCategoryAmount(r, incomeCatFilter), 0)
    ),
    onlineAmt: roundPKR(
      bankModeRows
        .filter((r) => r.paymentMode === "ONLINE")
        .reduce((s, r) => s + getCategoryAmount(r, incomeCatFilter), 0)
    ),
  };

  const filteredReceipts = catScopedReceipts.filter(
    (r) => matchesMode(r, incomeModeFilter) && (!hideAudited || !r.isAudited)
  );
  const filteredTotalAmt = roundPKR(
    filteredReceipts.reduce((s, r) => s + getCategoryAmount(r, incomeCatFilter), 0)
  );

  const incomeCatLabel =
    incomeCatFilter === "ALL"
      ? "All Income"
      : incomeCatFilter === "SOFTWARE"
      ? "Software"
      : incomeCatFilter === "SLA"
      ? "SLA"
      : "Other";
  const incomeModeLabel =
    incomeModeFilter === "ALL"
      ? ""
      : incomeModeFilter === "CASH"
      ? "Cash"
      : "Cheque / Bank";

  const filteredBank = bankTxs.filter(
    (b) =>
      (!onlyAnomalies || b.reconcileStatus !== "MATCHED") &&
      (!hideAudited || !b.isAudited)
  );
  const filteredExpenses = expenses.filter(
    (e) =>
      (!onlyAnomalies || e.reconcileStatus !== "MATCHED") &&
      (!hideAudited || !e.isAudited)
  );

  const activeAuditTotal =
    activeTab === "INCOME"
      ? catScopedReceipts.length
      : activeTab === "BANK"
      ? bankTxs.length
      : expenses.length;
  const activeAuditDone =
    activeTab === "INCOME"
      ? catScopedReceipts.filter((r) => Boolean(r.isAudited)).length
      : activeTab === "BANK"
      ? bankTxs.filter((b) => Boolean(b.isAudited)).length
      : expenses.filter((e) => Boolean(e.isAudited)).length;

  return (
    <AppShell
      month={month}
      onMonthChange={(m) => {
        setMonth(m);
        setSelectedBatchId(null);
      }}
      title="AI Photo Intake & 3-Way Audit Workbench"
      subtitle={`Drop WhatsApp photos (Bank Statement, Income & Expense sheets) for ${formatFiscalMonth(month)}`}
      actions={
        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold ${
              isLocked
                ? "bg-slate-900 text-white"
                : "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
            }`}
          >
            {isLocked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
            {isLocked ? "Month Locked" : "Open for Editing"}
          </span>
          <button
            onClick={() => {
              setManDate(`${month}-15`);
              setManualKind(activeTab === "INCOME" ? "INCOME" : "EXPENSE");
              setManCategory(activeTab === "INCOME" ? "SLA" : "OFFICE");
              setShowManualModal(true);
            }}
            disabled={isLocked}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold shadow-xs cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Manual Entry
          </button>
          <button
            onClick={() => patchReconcile({ action: "RUN_RECONCILE" })}
            disabled={isLocked}
            className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-700 ring-1 ring-slate-200 text-xs font-semibold cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Re-Run 3-Way Match
          </button>
        </div>
      }
    >
      <div className="space-y-5">
        {/* Unified Dropzone */}
        <label className="block bg-white rounded-2xl border-2 border-dashed border-indigo-200 hover:border-indigo-400 p-5 transition-all cursor-pointer group">
          <input
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => handleFiles(e.target.files)}
            disabled={uploading}
          />
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="w-11 h-11 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center group-hover:scale-105 transition-transform">
                {uploading ? (
                  <Sparkles className="w-5 h-5 animate-spin" />
                ) : (
                  <UploadCloud className="w-5 h-5" />
                )}
              </div>
              <div>
                <div className="text-sm font-bold text-slate-900">
                  {uploading
                    ? "Gemini Vision is reading & verifying math..."
                    : "Drop WhatsApp Photos Here (Income, Expense & Bank Statement)"}
                </div>
                <div className="text-xs text-slate-500 mt-0.5">
                  Auto-classifies each photo • 100% Bank row-by-row balance check • Deduplicates overlapping dates
                </div>
              </div>
            </div>
            <span className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-semibold shadow-xs">
              Select Photos
            </span>
          </div>
        </label>

        {/* Companion WhatsApp Text Note Bar */}
        <form
          onSubmit={handleWhatsAppNote}
          className="bg-white rounded-2xl ring-1 ring-slate-200/80 shadow-2xs p-3.5 flex flex-col sm:flex-row items-stretch sm:items-center gap-3"
        >
          <div className="flex items-center gap-2.5 flex-1">
            <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
              <MessageSquareText className="w-4 h-4" />
            </div>
            <input
              type="text"
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
              disabled={isLocked || parsingNote}
              placeholder='Paste companion WhatsApp note (e.g. "Kami, Laser, Jimmy, Tbs all received till nov and Alitra too" or "Cash Imran 50k")'
              className="flex-1 text-xs text-slate-800 placeholder:text-slate-400 bg-transparent focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={isLocked || parsingNote || !noteText.trim()}
            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold transition-all cursor-pointer shrink-0"
          >
            {parsingNote ? "Applying..." : "Apply Note"}
          </button>
        </form>

        {uploadMsg && (
          <div className="px-4 py-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-800 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
            <span>{uploadMsg}</span>
          </div>
        )}
        {errorMsg && (
          <div className="px-4 py-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-medium text-rose-800 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Split-Screen Audit Workbench */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Left Pane: Zoomable WhatsApp Photo Viewer */}
          <div className="xl:col-span-5 bg-white rounded-2xl ring-1 ring-slate-200/80 shadow-2xs overflow-hidden flex flex-col">
            <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2 bg-slate-50/70">
              <div className="flex items-center gap-2 min-w-0">
                <Eye className="w-4 h-4 text-slate-400 shrink-0" />
                <select
                  value={activeBatch?.id || ""}
                  onChange={(e) => {
                    setSelectedBatchId(Number(e.target.value));
                    setZoom(1);
                    setRotation(0);
                  }}
                  className="bg-transparent text-xs font-semibold text-slate-700 truncate focus:outline-none"
                >
                  {batches.length === 0 ? (
                    <option value="">No photos uploaded yet</option>
                  ) : (
                    batches.map((b) => (
                      <option key={b.id} value={b.id}>
                        [{b.sourceType.replace("_PHOTO", "")}] {b.fileName}
                      </option>
                    ))
                  )}
                </select>
              </div>
              <div className="flex items-center gap-1">
                <button
                  onClick={() => setZoom((z) => Math.max(0.6, z - 0.25))}
                  className="p-1.5 rounded-lg hover:bg-slate-200/70 text-slate-600 cursor-pointer"
                  title="Zoom Out"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => setZoom((z) => Math.min(3, z + 0.25))}
                  className="p-1.5 rounded-lg hover:bg-slate-200/70 text-slate-600 cursor-pointer"
                  title="Zoom In"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => setRotation((r) => (r + 90) % 360)}
                  className="p-1.5 rounded-lg hover:bg-slate-200/70 text-slate-600 cursor-pointer"
                  title="Rotate"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {activeBatch?.mathSummary && (
              <div
                className={`px-4 py-2 text-[11px] font-medium border-b ${
                  activeBatch.mathVerified
                    ? "bg-emerald-50/70 text-emerald-700 border-emerald-100"
                    : "bg-rose-50 text-rose-700 border-rose-100"
                }`}
              >
                {activeBatch.mathSummary}
              </div>
            )}

            <div className="h-[520px] overflow-auto bg-slate-900/95 flex items-center justify-center p-4">
              {activeBatch?.imageDataUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={activeBatch.imageDataUrl}
                  alt={activeBatch.fileName}
                  style={{
                    transform: `scale(${zoom}) rotate(${rotation}deg)`,
                    transformOrigin: "center center",
                  }}
                  className="max-w-full transition-transform duration-150 rounded shadow-lg"
                />
              ) : (
                <div className="text-center text-slate-400 text-xs px-6">
                  Upload a Bank Statement, Income Report, or Expense Report photo above to inspect it side-by-side here.
                </div>
              )}
            </div>
          </div>

          {/* Right Pane: Reconciliation & Exception Table */}
          <div className="xl:col-span-7 bg-white rounded-2xl ring-1 ring-slate-200/80 shadow-2xs overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl">
                {(["INCOME", "BANK", "EXPENSE"] as const).map((tab) => {
                  const count =
                    tab === "INCOME"
                      ? receipts.length
                      : tab === "BANK"
                      ? bankTxs.length
                      : expenses.length;
                  return (
                    <button
                      key={tab}
                      onClick={() => setActiveTab(tab)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                        activeTab === tab
                          ? "bg-white text-slate-900 shadow-2xs"
                          : "text-slate-500 hover:text-slate-800"
                      }`}
                    >
                      {tab === "INCOME" ? "Income" : tab === "BANK" ? "Bank" : "Expenses"} ({count})
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-semibold tabular-nums ${
                    activeAuditTotal > 0 && activeAuditDone === activeAuditTotal
                      ? "bg-emerald-100 text-emerald-800 ring-1 ring-emerald-200"
                      : "bg-slate-100 text-slate-600 ring-1 ring-slate-200"
                  }`}
                  title="Audited rows out of total rows in the current tab"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Audited {activeAuditDone}/{activeAuditTotal}
                </span>

                <button
                  onClick={() => setHideAudited((v) => !v)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                    hideAudited
                      ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                      : "bg-slate-50 text-slate-600 ring-1 ring-slate-200"
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {hideAudited ? "Hiding Audited" : "Hide Audited"}
                </button>

                <button
                  onClick={() => setOnlyAnomalies(!onlyAnomalies)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                    onlyAnomalies
                      ? "bg-rose-50 text-rose-700 ring-1 ring-rose-200"
                      : "bg-slate-50 text-slate-600 ring-1 ring-slate-200"
                  }`}
                >
                  <Filter className="w-3.5 h-3.5" />
                  {onlyAnomalies ? "Showing Flags Only" : "Show Flags Only"}
                </button>
              </div>
            </div>

            {activeTab === "INCOME" && (
              <div className="px-4 py-3 border-b border-slate-100 bg-slate-50/50 space-y-3">
                {/* Filter Row: Category Sub-Tabs & Payment Mode Pills */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        { key: "ALL", label: "All", count: incomeCounts.ALL },
                        { key: "SOFTWARE", label: "Software", count: incomeCounts.SOFTWARE },
                        { key: "SLA", label: "SLA", count: incomeCounts.SLA },
                        ...(incomeCounts.OTHER > 0 || incomeCatFilter === "OTHER"
                          ? [{ key: "OTHER" as const, label: "Other", count: incomeCounts.OTHER }]
                          : []),
                      ] as const
                    ).map((cat) => {
                      const active = incomeCatFilter === cat.key;
                      return (
                        <button
                          key={cat.key}
                          onClick={() => setIncomeCatFilter(cat.key)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all cursor-pointer tabular-nums ${
                            active
                              ? cat.key === "SOFTWARE"
                                ? "bg-indigo-600 text-white shadow-2xs"
                                : cat.key === "SLA"
                                ? "bg-emerald-600 text-white shadow-2xs"
                                : "bg-slate-800 text-white shadow-2xs"
                              : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100"
                          }`}
                        >
                          {cat.label} ({cat.count})
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        { key: "ALL", label: "All Modes", count: null },
                        { key: "CASH", label: "Cash", count: incomeAuditStats.cashCount },
                        { key: "BANK", label: "Cheque / Bank", count: incomeAuditStats.bankCount },
                      ] as const
                    ).map((m) => {
                      const active = incomeModeFilter === m.key;
                      return (
                        <button
                          key={m.key}
                          onClick={() => setIncomeModeFilter(m.key)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all cursor-pointer tabular-nums ${
                            active
                              ? m.key === "CASH"
                                ? "bg-emerald-100 text-emerald-800 ring-1 ring-emerald-300"
                                : m.key === "BANK"
                                ? "bg-indigo-100 text-indigo-800 ring-1 ring-indigo-300"
                                : "bg-slate-200 text-slate-800"
                              : "bg-white text-slate-500 ring-1 ring-slate-200 hover:bg-slate-100"
                          }`}
                        >
                          {m.label}
                          {m.count !== null ? ` (${m.count})` : ""}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Live 3-Card Audit Summary Strip */}
                <div className="grid grid-cols-3 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setIncomeModeFilter("ALL")}
                    className={`text-left px-3 py-2 rounded-xl bg-white transition-all cursor-pointer ${
                      incomeModeFilter === "ALL"
                        ? "ring-2 ring-slate-800 shadow-2xs"
                        : "ring-1 ring-slate-200 hover:ring-slate-300"
                    }`}
                  >
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                      {incomeCatLabel} Total
                    </div>
                    <div className="text-sm font-bold text-slate-900 tabular-nums mt-0.5">
                      Rs. {formatPKR(incomeAuditStats.totalAmt)}
                    </div>
                    <div className="text-[10px] text-slate-400 tabular-nums">
                      {incomeAuditStats.totalCount}{" "}
                      {incomeAuditStats.totalCount === 1 ? "entry" : "entries"}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setIncomeModeFilter((prev) => (prev === "CASH" ? "ALL" : "CASH"))
                    }
                    className={`text-left px-3 py-2 rounded-xl bg-white transition-all cursor-pointer ${
                      incomeModeFilter === "CASH"
                        ? "ring-2 ring-emerald-500 shadow-2xs"
                        : "ring-1 ring-slate-200 hover:ring-emerald-300"
                    }`}
                  >
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-emerald-700">
                      Cash
                    </div>
                    <div className="text-sm font-bold text-emerald-700 tabular-nums mt-0.5">
                      Rs. {formatPKR(incomeAuditStats.cashAmt)}
                    </div>
                    <div className="text-[10px] text-slate-400 tabular-nums">
                      {incomeAuditStats.cashCount}{" "}
                      {incomeAuditStats.cashCount === 1 ? "entry" : "entries"}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setIncomeModeFilter((prev) => (prev === "BANK" ? "ALL" : "BANK"))
                    }
                    className={`text-left px-3 py-2 rounded-xl bg-white transition-all cursor-pointer ${
                      incomeModeFilter === "BANK"
                        ? "ring-2 ring-indigo-500 shadow-2xs"
                        : "ring-1 ring-slate-200 hover:ring-indigo-300"
                    }`}
                  >
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-indigo-700">
                      Cheque / Bank
                    </div>
                    <div className="text-sm font-bold text-indigo-700 tabular-nums mt-0.5">
                      Rs. {formatPKR(incomeAuditStats.bankAmt)}
                    </div>
                    <div className="text-[10px] text-slate-400 tabular-nums truncate">
                      {incomeAuditStats.onlineAmt > 0
                        ? `Chq ${formatPKR(incomeAuditStats.chequeAmt)} • Online ${formatPKR(
                            incomeAuditStats.onlineAmt
                          )}`
                        : `${incomeAuditStats.bankCount} ${
                            incomeAuditStats.bankCount === 1 ? "entry" : "entries"
                          }`}
                    </div>
                  </button>
                </div>
              </div>
            )}

            <div className="overflow-x-auto max-h-[560px]">
              {activeTab === "INCOME" && (
                <table className="w-full text-left border-collapse">
                  <thead className="bg-slate-50 sticky top-0 z-10 text-[11px] font-semibold uppercase tracking-wider text-slate-500 border-b border-slate-200/80">
                    <tr>
                      <th className="py-2.5 pl-3 pr-1 w-9 text-center" title="Audited">
                        ✓
                      </th>
                      <th className="py-2.5 px-3">Customer</th>
                      <th className="py-2.5 px-3">Mode / Chq</th>
                      <th className="py-2.5 px-3 text-right">Amount</th>
                      <th className="py-2.5 px-3">Status & Flags</th>
                      <th className="py-2.5 px-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {filteredReceipts.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-10 text-center text-slate-400">
                          No matching income rows for {formatFiscalMonth(month)}
                          {incomeCatFilter !== "ALL" || incomeModeFilter !== "ALL" || hideAudited
                            ? " with the selected filters."
                            : "."}
                        </td>
                      </tr>
                    ) : (
                      filteredReceipts.map((r) => {
                        const missingInBank = r.paymentMode !== "CASH" && !r.linkedBankTxId;
                        const displayAmt = getCategoryAmount(r, incomeCatFilter);
                        const isSplitPortion =
                          incomeCatFilter !== "ALL" &&
                          Math.abs(displayAmt - Number(r.totalAmount)) > 0.01;
                        const isVisitRow = r.allocations.some((a) => a.category === "VISIT");
                        const isGenericVisitCustomer =
                          !r.customer ||
                          /^others?\s*\/?\s*visits?$/i.test(r.customer.name.trim());
                        const visitPartyName =
                          !isGenericVisitCustomer && r.customer
                            ? r.customer.name
                            : r.rawCustomerName &&
                              !/^others?\s*\/?\s*visits?$/i.test(r.rawCustomerName.trim())
                            ? r.rawCustomerName.trim()
                            : "Others";
                        return (
                        <tr
                          key={r.id}
                          onClick={() => r.uploadBatchId && setSelectedBatchId(r.uploadBatchId)}
                          className={`hover:bg-slate-50/90 cursor-pointer ${
                            missingInBank
                              ? "bg-rose-50/45"
                              : r.isAudited
                              ? "bg-emerald-50/40"
                              : ""
                          }`}
                        >
                          <td className="py-2.5 pl-3 pr-1 text-center">
                            <AuditToggle
                              checked={Boolean(r.isAudited)}
                              onToggle={() => toggleAudited("INCOME", r.id, !r.isAudited)}
                            />
                          </td>
                          <td className="py-2.5 px-3">
                            {isVisitRow && isGenericVisitCustomer ? (
                              <div className="flex items-center gap-1 font-semibold text-slate-800">
                                <span className="text-indigo-700">Visit •</span>
                                <EditableText
                                  value={visitPartyName}
                                  disabled={isLocked}
                                  placeholder="Customer name"
                                  onSave={(val) =>
                                    patchReconcile({
                                      action: "UPDATE_RECEIPT",
                                      id: r.id,
                                      rawCustomerName: val,
                                    })
                                  }
                                />
                              </div>
                            ) : (
                              <div className="flex items-center">
                                {isVisitRow && (
                                  <span className="font-semibold text-indigo-700 mr-1 whitespace-nowrap">
                                    Visit •
                                  </span>
                                )}
                                <select
                                  value={r.customerId || ""}
                                  onClick={(e) => e.stopPropagation()}
                                  onChange={(e) =>
                                    patchReconcile({
                                      action: "UPDATE_RECEIPT",
                                      id: r.id,
                                      customerId: Number(e.target.value) || null,
                                    })
                                  }
                                  className="font-semibold text-slate-800 bg-transparent border border-transparent hover:border-slate-200 rounded px-1 py-0.5 max-w-[160px]"
                                >
                                  <option value="">⚠ {r.rawCustomerName}</option>
                                  {customers.map((c) => (
                                    <option key={c.id} value={c.id}>
                                      {c.name}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            )}
                            <div className="text-[10px] text-slate-400 mt-0.5">
                              {r.allocations.map((a) => a.category).join(" + ")} •{" "}
                              {r.rawGivenTo || r.rawCollectedBy || "—"}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-slate-600 tabular-nums">
                            <span className="font-medium">{r.paymentMode}</span>
                            {r.chequeNo && (
                              <div className="text-[10px] text-slate-400">#{r.chequeNo}</div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right font-bold text-slate-900 tabular-nums">
                            {isSplitPortion ? (
                              <div>
                                <div>{formatPKR(displayAmt)}</div>
                                <div className="text-[10px] font-medium text-indigo-600">
                                  of {formatPKR(r.totalAmount)} split
                                </div>
                              </div>
                            ) : (
                              <EditableAmount
                                value={Number(r.totalAmount)}
                                disabled={isLocked}
                                onSave={(val) =>
                                  patchReconcile({
                                    action: "UPDATE_RECEIPT",
                                    id: r.id,
                                    totalAmount: val,
                                  })
                                }
                              />
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="flex flex-wrap items-center gap-1">
                              <StatusPill status={r.reconcileStatus} />
                              {missingInBank && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-100 text-rose-800">
                                  Not in Bank
                                </span>
                              )}
                            </div>
                            {r.anomalyReason && (
                              <div className="text-[11px] text-rose-600 mt-1 leading-snug">
                                {r.anomalyReason}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <div className="inline-flex items-center gap-1 flex-wrap justify-end">
                              {r.reconcileStatus !== "MATCHED" &&
                                !isLocked &&
                                r.customerId &&
                                r.anomalyReason?.includes("SLA rate") && (
                                  <button
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      patchReconcile({
                                        action: "UPDATE_SLA_RATE",
                                        receiptId: r.id,
                                        customerId: r.customerId,
                                        newRate: Number(r.totalAmount),
                                      });
                                    }}
                                    className="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-semibold text-[11px] cursor-pointer whitespace-nowrap"
                                    title="Update customer's permanent monthly SLA rate to this amount"
                                  >
                                    Set SLA → {formatPKR(r.totalAmount)}
                                  </button>
                                )}
                              {!isLocked && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openSplitModal(r);
                                  }}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-[11px] cursor-pointer"
                                  title="Split into SLA + Software or spread across 2–3 months & revise SLA rate"
                                >
                                  <Scissors className="w-3 h-3" />
                                  Split
                                </button>
                              )}
                              {r.reconcileStatus !== "MATCHED" && !isLocked && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    patchReconcile({
                                      action: "UPDATE_RECEIPT",
                                      id: r.id,
                                      reconcileStatus: "MATCHED",
                                    });
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-semibold text-[11px] cursor-pointer"
                                >
                                  Approve
                                </button>
                              )}
                              {!isLocked && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    patchReconcile({
                                      action: "DELETE_ITEM",
                                      itemType: "INCOME",
                                      id: r.id,
                                    });
                                  }}
                                  className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                                  title="Delete row"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                        );
                      })
                    )}
                  </tbody>
                  {filteredReceipts.length > 0 && (
                    <tfoot className="sticky bottom-0 z-10 bg-slate-50 border-t border-slate-200 text-xs font-bold text-slate-900">
                      <tr>
                        <td colSpan={3} className="py-2.5 px-3 text-slate-600 font-semibold">
                          Showing {filteredReceipts.length} {incomeCatLabel}
                          {incomeModeLabel ? ` ${incomeModeLabel}` : ""}{" "}
                          {filteredReceipts.length === 1 ? "entry" : "entries"}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-slate-900">
                          Rs. {formatPKR(filteredTotalAmt)}
                        </td>
                        <td colSpan={2} className="py-2.5 px-3" />
                      </tr>
                    </tfoot>
                  )}
                </table>
              )}

              {activeTab === "BANK" && (
                <table className="w-full text-left border-collapse">
                  <thead className="bg-slate-50 sticky top-0 z-10 text-[11px] font-semibold uppercase tracking-wider text-slate-500 border-b border-slate-200/80">
                    <tr>
                      <th className="py-2.5 pl-3 pr-1 w-9 text-center" title="Audited">
                        ✓
                      </th>
                      <th className="py-2.5 px-3">Date / Desc</th>
                      <th className="py-2.5 px-3">Customer / Talli</th>
                      <th className="py-2.5 px-3 text-right">Debit / Credit</th>
                      <th className="py-2.5 px-3">Status & Flags</th>
                      <th className="py-2.5 px-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {filteredBank.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-10 text-center text-slate-400">
                          {hideAudited || onlyAnomalies
                            ? "No matching bank transactions with the selected filters."
                            : `No bank transactions imported yet for ${formatFiscalMonth(month)}.`}
                        </td>
                      </tr>
                    ) : (
                      filteredBank.map((b) => {
                        const isCredit = Number(b.credit) > 0 && b.txType !== "RETURN";
                        const notOnSheets = isCredit && (!b.incomeReceipts || b.incomeReceipts.length === 0);
                        return (
                        <tr
                          key={b.id}
                          onClick={() => b.uploadBatchId && setSelectedBatchId(b.uploadBatchId)}
                          className={`hover:bg-slate-50/90 cursor-pointer ${
                            notOnSheets
                              ? "bg-amber-50/45"
                              : b.isAudited
                              ? "bg-emerald-50/40"
                              : ""
                          }`}
                        >
                          <td className="py-2.5 pl-3 pr-1 text-center">
                            <AuditToggle
                              checked={Boolean(b.isAudited)}
                              onToggle={() => toggleAudited("BANK", b.id, !b.isAudited)}
                            />
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-semibold text-slate-800 tabular-nums">
                              {b.postDate.slice(0, 10)}
                            </div>
                            <div className="text-[11px] text-slate-500 truncate max-w-[160px]">
                              {b.description} {b.chequeNo ? `(#${b.chequeNo})` : ""}
                            </div>
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="flex flex-col gap-1">
                              <select
                                value={b.customerId || ""}
                                disabled={isLocked}
                                onClick={(e) => e.stopPropagation()}
                                onChange={(e) =>
                                  patchReconcile({
                                    action: "UPDATE_BANK_TX",
                                    id: b.id,
                                    customerId: Number(e.target.value) || null,
                                    reconcileStatus: "MATCHED",
                                  })
                                }
                                className="text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 max-w-[150px]"
                              >
                                <option value="">— {b.txType} —</option>
                                {customers.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.name}
                                  </option>
                                ))}
                              </select>
                              <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-slate-500">
                                <span>Bank Month:</span>
                                <select
                                  value={b.fiscalMonth}
                                  disabled={isLocked}
                                  onClick={(e) => e.stopPropagation()}
                                  onChange={async (e) => {
                                    const nextM = e.target.value;
                                    if (nextM === b.fiscalMonth) return;
                                    if (lockedMonths.includes(nextM)) {
                                      setErrorMsg(
                                        `Cannot move into ${formatFiscalMonth(nextM)} because that month is locked. Unlock it on Monthly Closing first.`
                                      );
                                      return;
                                    }
                                    const ok = window.confirm(
                                      `Move this bank transaction from ${formatFiscalMonth(b.fiscalMonth)} to ${formatFiscalMonth(nextM)}'s Bank Statement?\n\nNote: This changes which month's Bank Closing Balance includes this deposit. To change a customer's SLA coverage month instead, use "Split" on the Income tab.`
                                    );
                                    if (!ok) return;
                                    const saved = await patchReconcile({
                                      action: "UPDATE_BANK_TX",
                                      id: b.id,
                                      targetFiscalMonth: nextM,
                                    });
                                    if (saved) {
                                      setUploadMsg(
                                        `Moved bank row to ${formatFiscalMonth(nextM)} (Bank Month / Talli).`
                                      );
                                    }
                                  }}
                                  className="bg-indigo-50/70 text-indigo-700 font-semibold rounded px-1.5 py-0.5 border border-indigo-100 cursor-pointer"
                                  title="Which month's Bank Statement / Closing Talli includes this deposit (NOT SLA coverage month)"
                                >
                                  {[
                                    "2026-07","2026-08","2026-09","2026-10","2026-11","2026-12",
                                    "2027-01","2027-02","2027-03","2027-04","2027-05","2027-06",
                                  ].map((m) => {
                                    const isMonthLocked = lockedMonths.includes(m);
                                    return (
                                      <option
                                        key={m}
                                        value={m}
                                        disabled={isMonthLocked && m !== b.fiscalMonth}
                                      >
                                        {isMonthLocked
                                          ? `🔒 ${formatFiscalMonth(m)} (Locked)`
                                          : formatFiscalMonth(m)}
                                      </option>
                                    );
                                  })}
                                </select>
                                {isCredit && (
                                  <select
                                    value={b.incomeReceipts?.[0]?.allocations?.[0]?.category || "SLA"}
                                    disabled={isLocked}
                                    onClick={(e) => e.stopPropagation()}
                                    onChange={(e) =>
                                      patchReconcile({
                                        action: "UPDATE_BANK_TX",
                                        id: b.id,
                                        category: e.target.value,
                                      })
                                    }
                                    className="bg-emerald-50/80 text-emerald-700 font-semibold rounded px-1.5 py-0.5 border border-emerald-200/70 cursor-pointer"
                                    title="Payment category (SLA / Software / Visit / Machine)"
                                  >
                                    {["SLA", "SOFTWARE", "VISIT", "MACHINE", "MR", "OTHER"].map((cat) => (
                                      <option key={cat} value={cat}>
                                        {cat}
                                      </option>
                                    ))}
                                  </select>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums">
                            {Number(b.credit) > 0 ? (
                              <span className="font-bold text-emerald-700">
                                +{formatPKR(b.credit)}
                              </span>
                            ) : (
                              <span className="font-bold text-rose-600">
                                -{formatPKR(b.debit)}
                              </span>
                            )}
                            <div className="text-[10px] text-slate-400">
                              Bal: {formatPKR(b.bankBalance, true)}
                            </div>
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="flex flex-wrap items-center gap-1">
                              <StatusPill status={b.reconcileStatus} />
                              {notOnSheets && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100 text-amber-800">
                                  Not on Sheets
                                </span>
                              )}
                            </div>
                            {b.anomalyReason && (
                              <div className="text-[11px] text-rose-600 mt-1 leading-snug">
                                {b.anomalyReason}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              {notOnSheets && !isLocked && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    patchReconcile({
                                      action: "CREATE_RECEIPT_FROM_BANK",
                                      id: b.id,
                                      category: "SLA",
                                    });
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-semibold text-[11px] cursor-pointer whitespace-nowrap"
                                  title="Create a linked Income Receipt for this bank deposit"
                                >
                                  + Receipt
                                </button>
                              )}
                              {b.reconcileStatus !== "MATCHED" && !isLocked && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    patchReconcile({
                                      action: "UPDATE_BANK_TX",
                                      id: b.id,
                                      reconcileStatus: "MATCHED",
                                    });
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-semibold text-[11px] cursor-pointer"
                                >
                                  Verify
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              )}

              {activeTab === "EXPENSE" && (
                <table className="w-full text-left border-collapse">
                  <thead className="bg-slate-50 sticky top-0 z-10 text-[11px] font-semibold uppercase tracking-wider text-slate-500 border-b border-slate-200/80">
                    <tr>
                      <th className="py-2.5 pl-3 pr-1 w-9 text-center" title="Audited">
                        ✓
                      </th>
                      <th className="py-2.5 px-3">Expense</th>
                      <th className="py-2.5 px-3">Category</th>
                      <th className="py-2.5 px-3 text-right">Amount</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {filteredExpenses.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-10 text-center text-slate-400">
                          {hideAudited || onlyAnomalies
                            ? "No matching expenses with the selected filters."
                            : `No expenses imported yet for ${formatFiscalMonth(month)}.`}
                        </td>
                      </tr>
                    ) : (
                      filteredExpenses.map((e) => (
                        <tr
                          key={e.id}
                          onClick={() => e.uploadBatchId && setSelectedBatchId(e.uploadBatchId)}
                          className={`hover:bg-slate-50/90 cursor-pointer ${
                            e.isAudited ? "bg-emerald-50/40" : ""
                          }`}
                        >
                          <td className="py-2.5 pl-3 pr-1 text-center">
                            <AuditToggle
                              checked={Boolean(e.isAudited)}
                              onToggle={() => toggleAudited("EXPENSE", e.id, !e.isAudited)}
                            />
                          </td>
                          <td className="py-2.5 px-3 font-semibold text-slate-800">
                            <EditableText
                              value={e.description}
                              disabled={isLocked}
                              onSave={(val) =>
                                patchReconcile({
                                  action: "UPDATE_EXPENSE",
                                  id: e.id,
                                  description: val,
                                })
                              }
                            />
                            <div className="flex items-center gap-1 text-[10px] text-slate-400 font-normal mt-0.5">
                              <input
                                type="date"
                                value={e.expenseDate.slice(0, 10)}
                                disabled={isLocked}
                                onClick={(ev) => ev.stopPropagation()}
                                onChange={(ev) => {
                                  if (ev.target.value) {
                                    patchReconcile({
                                      action: "UPDATE_EXPENSE",
                                      id: e.id,
                                      expenseDate: ev.target.value,
                                    });
                                  }
                                }}
                                className="bg-transparent border border-transparent hover:border-slate-200 focus:border-indigo-400 rounded px-1 py-0.5 text-[10px] text-slate-500 cursor-pointer focus:outline-none disabled:cursor-default"
                                title="Click to edit expense date"
                              />
                              <span>• {e.rawPaidBy || "Office"}</span>
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-slate-600">
                            <select
                              value={e.category}
                              disabled={isLocked}
                              onClick={(ev) => ev.stopPropagation()}
                              onChange={(ev) =>
                                patchReconcile({
                                  action: "UPDATE_EXPENSE",
                                  id: e.id,
                                  category: ev.target.value,
                                })
                              }
                              className="bg-transparent border border-transparent hover:border-slate-200 focus:border-indigo-400 rounded px-1 py-0.5 text-xs text-slate-700 cursor-pointer focus:outline-none disabled:cursor-default"
                            >
                              {[
                                "OFFICE",
                                "SALARY",
                                "RENT",
                                "HARDWARE",
                                "DONATION_PAID",
                                "BANK_FEE",
                                "BONUS",
                                "OTHER",
                              ].map((cat) => (
                                <option key={cat} value={cat}>
                                  {cat}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="py-2.5 px-3 text-right font-bold text-slate-900 tabular-nums">
                            <EditableAmount
                              value={Number(e.amount)}
                              disabled={isLocked}
                              onSave={(val) =>
                                patchReconcile({
                                  action: "UPDATE_EXPENSE",
                                  id: e.id,
                                  amount: val,
                                  reconcileStatus: "MATCHED",
                                })
                              }
                            />
                          </td>
                          <td className="py-2.5 px-3">
                            <StatusPill status={e.reconcileStatus} />
                            {e.anomalyReason && (
                              <div className="text-[11px] text-amber-700 mt-0.5">
                                {e.anomalyReason}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <div className="inline-flex items-center gap-1">
                              {e.reconcileStatus !== "MATCHED" && !isLocked && (
                                <button
                                  onClick={(ev) => {
                                    ev.stopPropagation();
                                    patchReconcile({ action: "APPROVE_EXPENSE", id: e.id });
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-semibold text-[11px] cursor-pointer"
                                >
                                  Approve
                                </button>
                              )}
                              {!isLocked && (
                                <button
                                  onClick={(ev) => {
                                    ev.stopPropagation();
                                    patchReconcile({
                                      action: "DELETE_ITEM",
                                      itemType: "EXPENSE",
                                      id: e.id,
                                    });
                                  }}
                                  className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                                  title="Delete row"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                  {filteredExpenses.length > 0 && (
                    <tfoot className="sticky bottom-0 z-10 bg-slate-50 border-t border-slate-200 text-xs font-bold text-slate-900">
                      <tr>
                        <td colSpan={3} className="py-2.5 px-3 text-slate-600 font-semibold">
                          Showing {filteredExpenses.length}{" "}
                          {filteredExpenses.length === 1 ? "expense" : "expenses"}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-slate-900">
                          Rs.{" "}
                          {formatPKR(
                            roundPKR(
                              filteredExpenses.reduce((s, x) => s + Number(x.amount), 0)
                            )
                          )}
                        </td>
                        <td colSpan={2} className="py-2.5 px-3" />
                      </tr>
                    </tfoot>
                  )}
                </table>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Manual Income / Expense Entry Modal */}
      {showManualModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleManualSubmit}
            className="bg-white rounded-2xl shadow-2xl ring-1 ring-slate-200 w-full max-w-md overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                Add Manual Entry — {formatFiscalMonth(month)}
              </h3>
              <button
                type="button"
                onClick={() => setShowManualModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3.5 text-xs">
              {/* Income vs Expense Toggle */}
              <div className="grid grid-cols-2 gap-1 bg-slate-100 p-1 rounded-xl">
                <button
                  type="button"
                  onClick={() => {
                    setManualKind("EXPENSE");
                    setManCategory("OFFICE");
                  }}
                  className={`py-1.5 rounded-lg font-semibold cursor-pointer ${
                    manualKind === "EXPENSE" ? "bg-white text-slate-900 shadow-2xs" : "text-slate-500"
                  }`}
                >
                  Expense
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setManualKind("INCOME");
                    setManCategory("SLA");
                  }}
                  className={`py-1.5 rounded-lg font-semibold cursor-pointer ${
                    manualKind === "INCOME" ? "bg-white text-slate-900 shadow-2xs" : "text-slate-500"
                  }`}
                >
                  Income
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Date</label>
                  <input
                    type="date"
                    required
                    value={manDate}
                    onChange={(e) => setManDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Amount (PKR)</label>
                  <input
                    type="number"
                    required
                    placeholder="e.g. 7500"
                    value={manAmount}
                    onChange={(e) => setManAmount(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 font-bold tabular-nums"
                  />
                </div>
              </div>

              {manualKind === "INCOME" ? (
                <>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Customer</label>
                    <select
                      value={manCustomerId}
                      onChange={(e) => setManCustomerId(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50"
                    >
                      <option value="">— Select existing or type new below —</option>
                      {customers.map((c) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </select>
                  </div>
                  {!manCustomerId && (
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Party / Customer Name</label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. Sabri, Bonzer"
                        value={manRawCustomer}
                        onChange={(e) => setManRawCustomer(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50"
                      />
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Category</label>
                      <select
                        value={manCategory}
                        onChange={(e) => setManCategory(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50"
                      >
                        {["SLA", "SOFTWARE", "VISIT", "MACHINE", "MR", "OTHER"].map((c) => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Payment Mode</label>
                      <select
                        value={manMode}
                        onChange={(e) => setManMode(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50"
                      >
                        <option value="CASH">Cash</option>
                        <option value="CHEQUE">Cheque</option>
                        <option value="ONLINE">Online</option>
                      </select>
                    </div>
                  </div>
                  {manMode === "CHEQUE" && (
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Cheque # (optional)</label>
                      <input
                        type="text"
                        value={manChq}
                        onChange={(e) => setManChq(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 tabular-nums"
                      />
                    </div>
                  )}
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Note (optional)</label>
                    <input
                      type="text"
                      value={manDesc}
                      onChange={(e) => setManDesc(e.target.value)}
                      placeholder="e.g. Direct cash software payment"
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50"
                    />
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Expense Description</label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Laptop Repair, Arfan Mobile, Courier"
                      value={manDesc}
                      onChange={(e) => setManDesc(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Category</label>
                      <select
                        value={manCategory}
                        onChange={(e) => setManCategory(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50"
                      >
                        {["OFFICE", "SALARY", "RENT", "HARDWARE", "DONATION_PAID", "BONUS", "OTHER"].map((c) => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Paid Via</label>
                      <select
                        value={manMode}
                        onChange={(e) => setManMode(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50"
                      >
                        <option value="CASH">Cash (Arfan)</option>
                        <option value="BANK">Bank</option>
                      </select>
                    </div>
                  </div>
                </>
              )}

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowManualModal(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={manSaving}
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold cursor-pointer"
                >
                  {manSaving ? "Saving..." : `Save ${manualKind === "INCOME" ? "Income" : "Expense"}`}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Split / Multi-Month Spread Modal */}
      {splitReceipt && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl ring-1 ring-slate-200 w-full max-w-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Split / Spread Payment — {splitReceipt.customer?.name || splitReceipt.rawCustomerName}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                  Receipt Total: <span className="font-bold text-slate-800">Rs. {formatPKR(splitReceipt.totalAmount)}</span>
                </p>
              </div>
              <button
                onClick={() => setSplitReceipt(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              {/* Quick Presets */}
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-semibold text-slate-500">Quick Presets:</span>
                <button
                  type="button"
                  onClick={() => applyMonthsPreset(2)}
                  className="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-semibold cursor-pointer"
                >
                  2 Months ({formatPKR(Number(splitReceipt.totalAmount) / 2)}/mo)
                </button>
                <button
                  type="button"
                  onClick={() => applyMonthsPreset(3)}
                  className="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-semibold cursor-pointer"
                >
                  3 Months
                </button>
                <button
                  type="button"
                  onClick={applySlaSoftwarePreset}
                  className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-semibold cursor-pointer"
                >
                  SLA + Software
                </button>
              </div>

              {/* Optional Customer SLA Rate Revision */}
              {splitReceipt.customerId && (
                <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 ring-1 ring-slate-200/70">
                  <div>
                    <div className="font-semibold text-slate-800">Update Monthly SLA Rate</div>
                    <div className="text-[11px] text-slate-500">
                      Current: Rs. {formatPKR(splitReceipt.customer?.defaultSlaRate || 0)}
                    </div>
                  </div>
                  <input
                    type="number"
                    value={splitNewSla}
                    onChange={(e) => setSplitNewSla(e.target.value)}
                    placeholder="e.g. 25000"
                    className="w-28 text-right px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-bold tabular-nums"
                  />
                </div>
              )}

              {/* Allocation Lines */}
              <div className="space-y-2">
                {splitLines.map((line, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                    <select
                      value={line.category}
                      onChange={(e) => {
                        const copy = [...splitLines];
                        copy[idx].category = e.target.value;
                        setSplitLines(copy);
                      }}
                      className="col-span-4 px-2 py-1.5 rounded-lg border border-slate-200 bg-slate-50 font-semibold"
                    >
                      {["SLA", "SOFTWARE", "VISIT", "MACHINE", "MR", "OTHER"].map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                    <select
                      value={line.coverageMonth}
                      onChange={(e) => {
                        const copy = [...splitLines];
                        copy[idx].coverageMonth = e.target.value;
                        setSplitLines(copy);
                      }}
                      className="col-span-4 px-2 py-1.5 rounded-lg border border-slate-200 bg-slate-50 font-semibold"
                    >
                      {[
                        "2026-07","2026-08","2026-09","2026-10","2026-11","2026-12",
                        "2027-01","2027-02","2027-03","2027-04","2027-05","2027-06",
                      ].map((m) => (
                        <option key={m} value={m}>{formatFiscalMonth(m)}</option>
                      ))}
                    </select>
                    <input
                      type="number"
                      value={line.amount}
                      onChange={(e) => {
                        const copy = [...splitLines];
                        copy[idx].amount = Number(e.target.value);
                        setSplitLines(copy);
                      }}
                      className="col-span-3 text-right px-2 py-1.5 rounded-lg border border-slate-200 font-bold tabular-nums"
                    />
                    <button
                      type="button"
                      onClick={() => setSplitLines(splitLines.filter((_, i) => i !== idx))}
                      disabled={splitLines.length <= 1}
                      className="col-span-1 text-slate-400 hover:text-rose-600 disabled:opacity-30 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}

                <button
                  type="button"
                  onClick={() =>
                    setSplitLines([...splitLines, { category: "SLA", amount: 0, coverageMonth: month }])
                  }
                  className="text-indigo-600 font-semibold hover:underline cursor-pointer"
                >
                  + Add Line
                </button>
              </div>

              {/* Exact Sum Check */}
              {(() => {
                const sum = roundPKR(splitLines.reduce((s, l) => s + Number(l.amount || 0), 0));
                const diff = roundPKR(Number(splitReceipt.totalAmount) - sum);
                const valid = Math.abs(diff) < 0.01;
                return (
                  <div className="pt-3 border-t border-slate-100 flex items-center justify-between">
                    <div className={`font-semibold tabular-nums ${valid ? "text-emerald-700" : "text-rose-600"}`}>
                      {valid
                        ? `100% Balanced (Rs. ${formatPKR(sum)})`
                        : `Difference: Rs. ${formatPKR(diff)} (must equal ${formatPKR(splitReceipt.totalAmount)})`}
                    </div>
                    <button
                      type="button"
                      disabled={!valid}
                      onClick={async () => {
                        await patchReconcile({
                          action: "UPDATE_RECEIPT",
                          id: splitReceipt.id,
                          reconcileStatus: "MATCHED",
                          allocations: splitLines,
                          ...(splitNewSla ? { newSlaRate: Number(splitNewSla) } : {}),
                        });
                        setSplitReceipt(null);
                      }}
                      className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white font-semibold cursor-pointer"
                    >
                      Save & Approve
                    </button>
                  </div>
                );
              })()}
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}

function EditableAmount({
  value,
  disabled,
  onSave,
}: {
  value: number;
  disabled?: boolean;
  onSave: (val: number) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(String(value));

  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  if (disabled) return <span>{formatPKR(value)}</span>;

  if (!editing) {
    return (
      <button
        onClick={(e) => {
          e.stopPropagation();
          setEditing(true);
        }}
        className="hover:text-indigo-600 hover:underline decoration-dotted underline-offset-4 cursor-pointer tabular-nums"
        title="Click to edit amount"
      >
        {formatPKR(value)}
      </button>
    );
  }

  return (
    <input
      type="number"
      autoFocus
      value={draft}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        setEditing(false);
        const n = Number(draft);
        if (Number.isFinite(n) && n !== value) onSave(n);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          setEditing(false);
          const n = Number(draft);
          if (Number.isFinite(n) && n !== value) onSave(n);
        } else if (e.key === "Escape") {
          setEditing(false);
          setDraft(String(value));
        }
      }}
      className="w-24 text-right px-1.5 py-0.5 rounded border border-indigo-400 bg-white text-slate-900 font-bold tabular-nums focus:outline-none"
    />
  );
}

function EditableText({
  value,
  disabled,
  onSave,
  placeholder,
}: {
  value: string;
  disabled?: boolean;
  onSave: (val: string) => void;
  placeholder?: string;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);

  useEffect(() => {
    setDraft(value);
  }, [value]);

  if (disabled) return <span>{value}</span>;

  if (!editing) {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setDraft(value);
          setEditing(true);
        }}
        className="text-left hover:text-indigo-600 hover:underline decoration-dotted underline-offset-4 cursor-pointer"
        title="Click to edit description"
      >
        {value || placeholder || "Add description"}
      </button>
    );
  }

  const commit = () => {
    setEditing(false);
    const trimmed = draft.trim();
    if (trimmed && trimmed !== value) onSave(trimmed);
    else setDraft(value);
  };

  return (
    <input
      type="text"
      autoFocus
      value={draft}
      placeholder={placeholder}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          commit();
        } else if (e.key === "Escape") {
          setEditing(false);
          setDraft(value);
        }
      }}
      className="w-full max-w-[220px] px-1.5 py-0.5 rounded border border-indigo-400 bg-white text-slate-900 font-semibold text-xs focus:outline-none"
    />
  );
}

function AuditToggle({
  checked,
  onToggle,
}: {
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={(ev) => {
        ev.stopPropagation();
        onToggle();
      }}
      title={checked ? "Marked as Audited (click to undo)" : "Mark as Audited"}
      aria-label={checked ? "Marked as Audited" : "Mark as Audited"}
      className={`w-5 h-5 rounded-full inline-flex items-center justify-center transition-all cursor-pointer ${
        checked
          ? "bg-emerald-600 text-white hover:bg-emerald-700 shadow-2xs"
          : "bg-white border border-slate-300 hover:border-emerald-500 text-transparent hover:text-emerald-300"
      }`}
    >
      <CheckCircle2 className="w-3.5 h-3.5" />
    </button>
  );
}

function StatusPill({ status }: { status: string }) {
  if (status === "MATCHED") {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/70">
        Matched
      </span>
    );
  }
  if (status === "ANOMALY") {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-50 text-rose-700 ring-1 ring-rose-200">
        Anomaly
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-700 ring-1 ring-amber-200">
      Review
    </span>
  );
}

export default function ReconcilePage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-slate-500">Loading Audit Workbench...</div>}>
      <ReconcileContent />
    </Suspense>
  );
}
