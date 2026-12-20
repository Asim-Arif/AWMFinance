import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getMonthlyFinancialSummary } from "@/lib/reconcile";
import { getFiscalYear, getFiscalYearMonths, roundPKR, toNumber } from "@/lib/money";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const month = searchParams.get("month") || "ALL";
  const isAll = month === "ALL";
  const fy = isAll ? (searchParams.get("fy") || "26-27") : getFiscalYear(month);
  const fyMonths = getFiscalYearMonths(fy);

  const [recentBatches, activeProjects, fyAllocations, fyExpenses, fyBankTxs, fyReceipts, fyDrawings] =
    await Promise.all([
      prisma.uploadBatch.findMany({
        orderBy: { createdAt: "desc" },
        take: 6,
        select: {
          id: true,
          fiscalMonth: true,
          sourceType: true,
          fileName: true,
          mathVerified: true,
          mathSummary: true,
          status: true,
          createdAt: true,
        },
      }),
      prisma.sdProject.findMany({
        where: { status: "ACTIVE" },
        include: { allocations: true },
      }),
      prisma.incomeAllocation.findMany({
        where: { receipt: { fiscalMonth: { in: fyMonths } } },
        include: { receipt: { select: { fiscalMonth: true } } },
      }),
      prisma.expenseEntry.findMany({
        where: { fiscalMonth: { in: fyMonths } },
        select: { fiscalMonth: true, category: true, amount: true, paymentMode: true, reconcileStatus: true },
      }),
      prisma.bankTransaction.findMany({
        where: { fiscalMonth: { in: fyMonths } },
        select: { fiscalMonth: true, debit: true, credit: true, txType: true, reconcileStatus: true },
      }),
      prisma.incomeReceipt.findMany({
        where: { fiscalMonth: { in: fyMonths } },
        select: { fiscalMonth: true, totalAmount: true, paymentMode: true, reconcileStatus: true },
      }),
      prisma.partnerDrawing.findMany({
        where: { fiscalMonth: { in: fyMonths } },
        select: { fiscalMonth: true, amount: true, paymentMode: true },
      }),
    ]);

  let summary;
  let salaryExpenses = 0;
  let officeExpenses = 0;

  if (isAll) {
    // Aggregate full FY 26-27 totals across all 9 cards
    const bankCredits = roundPKR(
      fyBankTxs.reduce((s, t) => s + (t.txType === "RETURN" ? 0 : toNumber(t.credit)), 0)
    );
    const bankDebits = roundPKR(
      fyBankTxs.reduce((s, t) => s + (t.txType === "RETURN" ? 0 : toNumber(t.debit)), 0)
    );
    const btcInflowToCash = roundPKR(
      fyBankTxs.filter((t) => t.txType === "BTC").reduce((s, t) => s + toNumber(t.debit), 0)
    );
    const bankClosing = roundPKR(bankCredits - bankDebits);

    const cashReceipts = roundPKR(
      fyReceipts.filter((r) => r.paymentMode === "CASH").reduce((s, r) => s + toNumber(r.totalAmount), 0)
    );
    const cashExpenses = roundPKR(
      fyExpenses.filter((e) => e.paymentMode === "CASH").reduce((s, e) => s + toNumber(e.amount), 0)
    );
    const cashDrawings = roundPKR(
      fyDrawings.filter((d) => d.paymentMode === "CASH").reduce((s, d) => s + toNumber(d.amount), 0)
    );
    const cashClosing = roundPKR(cashReceipts + btcInflowToCash - cashExpenses - cashDrawings);

    const totalContract = roundPKR(
      fyAllocations
        .filter((a) => a.category === "SLA" || a.category === "MR")
        .reduce((s, a) => s + toNumber(a.amount), 0)
    );
    const totalSoftware = roundPKR(
      fyAllocations
        .filter((a) => a.category === "SOFTWARE")
        .reduce((s, a) => s + toNumber(a.amount), 0)
    );
    const totalOther = roundPKR(
      fyAllocations
        .filter((a) => !["SLA", "MR", "SOFTWARE"].includes(a.category))
        .reduce((s, a) => s + toNumber(a.amount), 0)
    );
    const totalExpenses = roundPKR(fyExpenses.reduce((s, e) => s + toNumber(e.amount), 0));

    const donationAccrued = roundPKR(totalSoftware * 0.1);
    const donationPaid = roundPKR(
      fyExpenses.filter((e) => e.category === "DONATION_PAID").reduce((s, e) => s + toNumber(e.amount), 0) +
        fyBankTxs.filter((t) => t.txType === "DONATION").reduce((s, t) => s + toNumber(t.debit), 0)
    );
    const donationPayable = roundPKR(donationAccrued - donationPaid);

    const anomaliesCount =
      fyBankTxs.filter((b) => b.reconcileStatus === "ANOMALY").length +
      fyReceipts.filter((r) => r.reconcileStatus === "ANOMALY").length +
      fyExpenses.filter((e) => e.reconcileStatus === "ANOMALY").length;
    const reviewCount =
      fyBankTxs.filter((b) => b.reconcileStatus === "NEEDS_REVIEW").length +
      fyReceipts.filter((r) => r.reconcileStatus === "NEEDS_REVIEW").length +
      fyExpenses.filter((e) => e.reconcileStatus === "NEEDS_REVIEW").length;

    // Use the latest active month inside the selected FY for pending SLA list
    const activeFyMonths = fyMonths.filter(
      (m) =>
        fyReceipts.some((r) => r.fiscalMonth === m) ||
        fyBankTxs.some((b) => b.fiscalMonth === m)
    );
    const refMonth =
      fy === "26-27"
        ? "2026-10"
        : activeFyMonths[activeFyMonths.length - 1] || fyMonths[fyMonths.length - 1];
    const refSummary = await getMonthlyFinancialSummary(refMonth);

    summary = {
      fiscalMonth: "ALL",
      isLocked: false,
      bankOpening: 0,
      cashOpening: 0,
      totalForward: 0,
      bankCredits,
      bankDebits,
      btcInflowToCash,
      bankClosing,
      cashReceipts,
      cashExpenses,
      cashDrawings,
      cashClosing,
      totalBalance: roundPKR(bankClosing + cashClosing),
      totalContract,
      totalSoftware,
      totalOther,
      totalExpenses,
      donationOpening: 0,
      donationAccrued,
      donationPaid,
      donationPayable,
      custodyBreakdown: [],
      missingSlaCustomers: refSummary.missingSlaCustomers,
      anomaliesCount,
      reviewCount,
    };

    salaryExpenses = roundPKR(
      fyExpenses.filter((e) => e.category === "SALARY").reduce((s, e) => s + toNumber(e.amount), 0)
    );
    officeExpenses = roundPKR(
      fyExpenses.filter((e) => e.category !== "SALARY").reduce((s, e) => s + toNumber(e.amount), 0)
    );
  } else {
    summary = await getMonthlyFinancialSummary(month);
    const curMonthExps = fyExpenses.filter((e) => e.fiscalMonth === month);
    salaryExpenses = roundPKR(
      curMonthExps.filter((e) => e.category === "SALARY").reduce((s, e) => s + toNumber(e.amount), 0)
    );
    officeExpenses = roundPKR(
      curMonthExps.filter((e) => e.category !== "SALARY").reduce((s, e) => s + toNumber(e.amount), 0)
    );
  }

  const sdOutstanding = roundPKR(
    activeProjects.reduce((sum, p) => {
      const extraRec = p.allocations.reduce((s, a) => s + toNumber(a.amount), 0);
      const bal = Math.max(0, toNumber(p.netAmount) - toNumber(p.recoveredBase) - extraRec);
      return sum + bal;
    }, 0)
  );

  // Build FY monthly revenue & expense trend (by receipt fiscalMonth so it matches Overview & Yearly Summary 100%)
  const monthlyTrend = fyMonths.map((m) => {
    const mAllocs = fyAllocations.filter((a) => a.receipt.fiscalMonth === m);
    const mExps = fyExpenses.filter((e) => e.fiscalMonth === m);
    const sla = roundPKR(
      mAllocs
        .filter((a) => a.category === "SLA" || a.category === "MR")
        .reduce((s, a) => s + toNumber(a.amount), 0)
    );
    const software = roundPKR(
      mAllocs
        .filter((a) => a.category === "SOFTWARE")
        .reduce((s, a) => s + toNumber(a.amount), 0)
    );
    const other = roundPKR(
      mAllocs
        .filter((a) => !["SLA", "MR", "SOFTWARE"].includes(a.category))
        .reduce((s, a) => s + toNumber(a.amount), 0)
    );
    const expenses = roundPKR(mExps.reduce((s, e) => s + toNumber(e.amount), 0));
    return { month: m, sla, software, other, expenses, total: roundPKR(sla + software + other) };
  });

  return NextResponse.json({
    fiscalYear: fy,
    isAll,
    summary,
    salaryExpenses,
    officeExpenses,
    sdActiveCount: activeProjects.length,
    sdOutstanding,
    recentBatches,
    monthlyTrend,
  });
}
