import { NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { prisma } from "@/lib/prisma";
import { getMonthlyFinancialSummary } from "@/lib/reconcile";
import { formatFiscalMonth, getFiscalYear, getFiscalYearMonths, roundPKR, toNumber } from "@/lib/money";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const month = searchParams.get("month") || "2026-10";
  const fy = searchParams.get("fy") || getFiscalYear(month);
  const fyMonths = getFiscalYearMonths(fy);

  const [summary, receipts, expenses, bankTxs, sdProjects, customers, allocations] = await Promise.all([
    getMonthlyFinancialSummary(month),
    prisma.incomeReceipt.findMany({ where: { fiscalMonth: month }, include: { customer: true, allocations: true } }),
    prisma.expenseEntry.findMany({ where: { fiscalMonth: month } }),
    prisma.bankTransaction.findMany({ where: { fiscalMonth: month }, include: { customer: true }, orderBy: { postDate: "asc" } }),
    prisma.sdProject.findMany({ include: { allocations: true }, orderBy: { id: "desc" } }),
    prisma.customer.findMany({ orderBy: { name: "asc" } }),
    prisma.incomeAllocation.findMany({ where: { coverageMonth: { in: fyMonths } }, include: { receipt: true } }),
  ]);

  const wb = XLSX.utils.book_new();

  // Sheet 1: Monthly Closing Summary
  const summaryRows = [
    ["AWM Systems Inc. — Monthly Closing Backup", formatFiscalMonth(month)],
    [],
    ["Metric", "Amount (PKR)"],
    ["Bank Forward", summary.bankOpening],
    ["Cash Forward", summary.cashOpening],
    ["Total Forward", summary.totalForward],
    ["Cash Receipts", summary.cashReceipts],
    ["Bank-to-Cash (BTC)", summary.btcInflowToCash],
    ["Cash Expenses", summary.cashExpenses],
    ["Closing Cash", summary.cashClosing],
    ["Bank Credits", summary.bankCredits],
    ["Bank Debits", summary.bankDebits],
    ["Bank Closing", summary.bankClosing],
    ["Total Balance", summary.totalBalance],
    ["Software Income", summary.totalSoftware],
    ["10% Donation Accrued", summary.donationAccrued],
    ["Donation Paid", summary.donationPaid],
    ["Donation Payable", summary.donationPayable],
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summaryRows), "Closing_Summary");

  // Sheet 2: Monthly Contracts Matrix
  const matrixHeader = ["Customer", "Contract", ...fyMonths.map(formatFiscalMonth), "Total"];
  const matrixData = customers.map((c) => {
    const vals = fyMonths.map((m) =>
      roundPKR(
        allocations
          .filter((a) => a.receipt.customerId === c.id && a.coverageMonth === m && (a.category === "SLA" || a.category === "MR"))
          .reduce((s, a) => s + toNumber(a.amount), 0)
      )
    );
    const total = roundPKR(vals.reduce((s, v) => s + v, 0));
    return [c.name, toNumber(c.defaultSlaRate), ...vals, total];
  });
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([matrixHeader, ...matrixData]), `Monthly_${fy}`);

  // Sheet 3: Bank Ledger
  const bankHeader = ["Date", "Description", "Cheque No", "Debit", "Credit", "Balance", "Customer/Note", "Closing Talli", "Status"];
  const bankRows = bankTxs.map((b) => [
    b.postDate.toISOString().slice(0, 10),
    b.description,
    b.chequeNo || "",
    toNumber(b.debit),
    toNumber(b.credit),
    toNumber(b.bankBalance),
    b.customer?.name || b.note || "",
    formatFiscalMonth(b.fiscalMonth),
    b.reconcileStatus,
  ]);
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([bankHeader, ...bankRows]), "Bank_Ledger");

  // Sheet 4: Income & Expenses Detail
  const incHeader = ["Date", "Customer", "Mode", "Cheque No", "Amount", "Status", "Anomaly"];
  const incRows = receipts.map((r) => [
    r.receiptDate.toISOString().slice(0, 10),
    r.customer?.name || r.rawCustomerName,
    r.paymentMode,
    r.chequeNo || "",
    toNumber(r.totalAmount),
    r.reconcileStatus,
    r.anomalyReason || "",
  ]);
  const expHeader = ["Date", "Category", "Description", "Mode", "Amount"];
  const expRows = expenses.map((e) => [
    e.expenseDate.toISOString().slice(0, 10),
    e.category,
    e.description,
    e.paymentMode,
    toNumber(e.amount),
  ]);
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([incHeader, ...incRows]), "Income_Detail");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([expHeader, ...expRows]), "Expense_Detail");

  // Sheet 5: SD Projects
  const sdHeader = ["Order No", "Party", "Description", "Net Amount", "Recovered", "Balance", "Status"];
  const sdRows = sdProjects.map((p) => {
    const rec = roundPKR(toNumber(p.recoveredBase) + p.allocations.reduce((s, a) => s + toNumber(a.amount), 0));
    const net = roundPKR(toNumber(p.netAmount));
    return [p.orderNo, p.partyName, p.description, net, rec, roundPKR(net - rec), p.status];
  });
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([sdHeader, ...sdRows]), "SD_Projects");

  const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
  return new NextResponse(buffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="AWM_Finance_${month}.xlsx"`,
    },
  });
}
