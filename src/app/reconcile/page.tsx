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
  const [onlyAnomalies, setOnlyAnomalies] = useState(false);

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

  async function patchReconcile(payload: Record<string, unknown>) {
    await fetch("/api/reconcile", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...payload, fiscalMonth: month }),
    });
    await loadData();
  }

  const activeBatch = batches.find((b) => b.id === selectedBatchId) || batches[0] || null;
  const filteredReceipts = onlyAnomalies
    ? receipts.filter((r) => r.reconcileStatus !== "MATCHED")
    : receipts;
  const filteredBank = onlyAnomalies
    ? bankTxs.filter((b) => b.reconcileStatus !== "MATCHED")
    : bankTxs;
  const filteredExpenses = onlyAnomalies
    ? expenses.filter((e) => e.reconcileStatus !== "MATCHED")
    : expenses;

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

            <div className="overflow-x-auto max-h-[560px]">
              {activeTab === "INCOME" && (
                <table className="w-full text-left border-collapse">
                  <thead className="bg-slate-50 sticky top-0 z-10 text-[11px] font-semibold uppercase tracking-wider text-slate-500 border-b border-slate-200/80">
                    <tr>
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
                        <td colSpan={5} className="py-10 text-center text-slate-400">
                          No income rows to display for {formatFiscalMonth(month)}.
                        </td>
                      </tr>
                    ) : (
                      filteredReceipts.map((r) => {
                        const missingInBank = r.paymentMode !== "CASH" && !r.linkedBankTxId;
                        return (
                        <tr
                          key={r.id}
                          onClick={() => r.uploadBatchId && setSelectedBatchId(r.uploadBatchId)}
                          className={`hover:bg-slate-50/90 cursor-pointer ${
                            missingInBank ? "bg-rose-50/45" : ""
                          }`}
                        >
                          <td className="py-2.5 px-3">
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
                </table>
              )}

              {activeTab === "BANK" && (
                <table className="w-full text-left border-collapse">
                  <thead className="bg-slate-50 sticky top-0 z-10 text-[11px] font-semibold uppercase tracking-wider text-slate-500 border-b border-slate-200/80">
                    <tr>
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
                        <td colSpan={5} className="py-10 text-center text-slate-400">
                          No bank transactions imported yet for {formatFiscalMonth(month)}.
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
                            notOnSheets ? "bg-amber-50/45" : ""
                          }`}
                        >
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
                                <span>Talli:</span>
                                <select
                                  value={b.fiscalMonth}
                                  disabled={isLocked}
                                  onClick={(e) => e.stopPropagation()}
                                  onChange={(e) =>
                                    patchReconcile({
                                      action: "UPDATE_BANK_TX",
                                      id: b.id,
                                      targetFiscalMonth: e.target.value,
                                    })
                                  }
                                  className="bg-indigo-50/70 text-indigo-700 font-semibold rounded px-1.5 py-0.5 border border-indigo-100 cursor-pointer"
                                  title="Closing Talli month"
                                >
                                  {[
                                    "2026-07","2026-08","2026-09","2026-10","2026-11","2026-12",
                                    "2027-01","2027-02","2027-03","2027-04","2027-05","2027-06",
                                  ].map((m) => (
                                    <option key={m} value={m}>
                                      {formatFiscalMonth(m)}
                                    </option>
                                  ))}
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
                            {b.reconcileStatus !== "MATCHED" && (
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
                        <td colSpan={5} className="py-10 text-center text-slate-400">
                          No expenses imported yet for {formatFiscalMonth(month)}.
                        </td>
                      </tr>
                    ) : (
                      filteredExpenses.map((e) => (
                        <tr
                          key={e.id}
                          onClick={() => e.uploadBatchId && setSelectedBatchId(e.uploadBatchId)}
                          className="hover:bg-slate-50/90 cursor-pointer"
                        >
                          <td className="py-2.5 px-3 font-semibold text-slate-800">
                            {e.description}
                            <div className="text-[10px] text-slate-400 font-normal">
                              {e.expenseDate.slice(0, 10)} • {e.rawPaidBy || "Office"}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-slate-600">{e.category}</td>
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
