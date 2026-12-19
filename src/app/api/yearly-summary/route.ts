import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getFiscalYearMonths, roundPKR, toNumber } from "@/lib/money";

export const DEFAULT_PROFIT_SPLITS = [
  { name: "Asim", pct: 37.5 },
  { name: "Arfan", pct: 30.5 },
  { name: "Usman", pct: 15 },
  { name: "Wasiq", pct: 7 },
  { name: "Imran", pct: 3.5 },
  { name: "Farrukh", pct: 3.5 },
  { name: "Bilal", pct: 3 },
];

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const fy = searchParams.get("fy") || "26-27";
  const months = getFiscalYearMonths(fy);

  const [allocations, expenses, bankTxs, drawings] = await Promise.all([
    prisma.incomeAllocation.findMany({
      where: { receipt: { fiscalMonth: { in: months } } },
      include: { receipt: { select: { fiscalMonth: true } } },
    }),
    prisma.expenseEntry.findMany({
      where: { fiscalMonth: { in: months } },
    }),
    prisma.bankTransaction.findMany({
      where: { fiscalMonth: { in: months }, txType: "DONATION" },
    }),
    prisma.partnerDrawing.findMany({
      where: { fiscalMonth: { in: months } },
      include: { member: true },
    }),
  ]);

  const drawingPeople = ["Asim", "Arfan", "Wasiq", "Usman", "Imran", "Farrukh", "Bilal", "Mazhar"];

  const contract: Record<string, number> = {};
  const software: Record<string, number> = {};
  const otherIncome: Record<string, number> = {};
  const expenseRow: Record<string, number> = {};
  const donationAccrued: Record<string, number> = {};
  const donationPaid: Record<string, number> = {};
  const donationPayableRunning: Record<string, number> = {};
  const takenByPerson: Record<string, Record<string, number>> = {};
  const netBalance: Record<string, number> = {};

  for (const person of drawingPeople) {
    takenByPerson[person] = {};
  }

  let runningDonPayable = 0;

  for (const m of months) {
    const mAllocs = allocations.filter((a) => a.receipt.fiscalMonth === m);
    const mExps = expenses.filter((e) => e.fiscalMonth === m);
    const mDonBank = bankTxs.filter((b) => b.fiscalMonth === m);
    const mDraw = drawings.filter((d) => d.fiscalMonth === m);

    const cAmt = roundPKR(
      mAllocs
        .filter((a) => a.category === "SLA" || a.category === "MR")
        .reduce((s, a) => s + toNumber(a.amount), 0)
    );
    const sAmt = roundPKR(
      mAllocs
        .filter((a) => a.category === "SOFTWARE")
        .reduce((s, a) => s + toNumber(a.amount), 0)
    );
    const oAmt = roundPKR(
      mAllocs
        .filter((a) => !["SLA", "MR", "SOFTWARE"].includes(a.category))
        .reduce((s, a) => s + toNumber(a.amount), 0)
    );
    const eAmt = roundPKR(
      mExps
        .filter((e) => e.category !== "DONATION_PAID")
        .reduce((s, e) => s + toNumber(e.amount), 0)
    );
    const dAcc = roundPKR(sAmt * 0.1);
    const dPaid = roundPKR(
      mExps
        .filter((e) => e.category === "DONATION_PAID")
        .reduce((s, e) => s + toNumber(e.amount), 0) +
        mDonBank.reduce((s, b) => s + toNumber(b.debit), 0)
    );
    runningDonPayable = roundPKR(runningDonPayable + dAcc - dPaid);

    let monthTaken = 0;
    for (const person of drawingPeople) {
      const amt = roundPKR(
        mDraw
          .filter((d) => d.member.name.toLowerCase() === person.toLowerCase())
          .reduce((s, d) => s + toNumber(d.amount), 0)
      );
      takenByPerson[person][m] = amt;
      monthTaken = roundPKR(monthTaken + amt);
    }

    contract[m] = cAmt;
    software[m] = sAmt;
    otherIncome[m] = oAmt;
    expenseRow[m] = eAmt;
    donationAccrued[m] = dAcc;
    donationPaid[m] = dPaid;
    donationPayableRunning[m] = runningDonPayable;
    netBalance[m] = roundPKR(cAmt + sAmt + oAmt - eAmt - dPaid - monthTaken);
  }

  const sumRow = (obj: Record<string, number>) =>
    roundPKR(Object.values(obj).reduce((s, v) => s + v, 0));

  const totals = {
    contract: sumRow(contract),
    software: sumRow(software),
    otherIncome: sumRow(otherIncome),
    expenses: sumRow(expenseRow),
    donationAccrued: sumRow(donationAccrued),
    donationPaid: sumRow(donationPaid),
    donationPayable: runningDonPayable,
    takenByPerson: Object.fromEntries(
      drawingPeople.map((p) => [p, sumRow(takenByPerson[p])])
    ),
    netBalance: sumRow(netBalance),
  };

  // Distributable Profit = Total Revenue - Total Expenses - 10% Donation Accrued
  const profitForDistribution = roundPKR(
    totals.contract + totals.software + totals.otherIncome - totals.expenses - totals.donationAccrued
  );

  const profitSplits = DEFAULT_PROFIT_SPLITS.map((sp) => {
    const grossShare = roundPKR((profitForDistribution * sp.pct) / 100);
    const taken = totals.takenByPerson[sp.name] || 0;
    return {
      name: sp.name,
      pct: sp.pct,
      grossShare,
      taken,
      remaining: roundPKR(grossShare - taken),
    };
  });

  // Build FY Monthly Salaries Matrix from actual SALARY expense entries
  const salaryExps = expenses.filter((e) => e.category === "SALARY");
  const staffMap = new Map<string, Record<string, number>>();
  for (const e of salaryExps) {
    const cleanName = e.description
      .replace(/^salary\s*[-–:]\s*/i, "")
      .trim() || e.description.trim();
    if (!staffMap.has(cleanName)) {
      staffMap.set(cleanName, Object.fromEntries(months.map((m) => [m, 0])));
    }
    const row = staffMap.get(cleanName)!;
    row[e.fiscalMonth] = roundPKR((row[e.fiscalMonth] || 0) + toNumber(e.amount));
  }

  const salaryMatrix = Array.from(staffMap.entries())
    .map(([name, byMonth]) => ({
      name,
      byMonth,
      ytdTotal: sumRow(byMonth),
    }))
    .sort((a, b) => b.ytdTotal - a.ytdTotal);

  const salaryColumnTotals: Record<string, number> = {};
  for (const m of months) {
    salaryColumnTotals[m] = roundPKR(
      salaryMatrix.reduce((s, r) => s + (r.byMonth[m] || 0), 0)
    );
  }
  const ytdSalariesTotal = sumRow(salaryColumnTotals);

  // Partner Total Compensation = YTD Salary + Profit Share
  const totalCompensation = profitSplits.map((sp) => {
    const matchedStaff = salaryMatrix.find(
      (s) => s.name.toLowerCase() === sp.name.toLowerCase() || s.name.toLowerCase().includes(sp.name.toLowerCase())
    );
    const ytdSalary = matchedStaff ? matchedStaff.ytdTotal : 0;
    return {
      name: sp.name,
      pct: sp.pct,
      ytdSalary,
      profitShare: sp.grossShare,
      totalEarned: roundPKR(ytdSalary + sp.grossShare),
      shareTaken: sp.taken,
      remainingShare: sp.remaining,
    };
  });

  return NextResponse.json({
    fy,
    months,
    rows: {
      contract,
      software,
      otherIncome,
      expenses: expenseRow,
      donationAccrued,
      donationPaid,
      donationPayableRunning,
      takenByPerson,
      netBalance,
    },
    totals,
    profitForDistribution,
    profitSplits,
    salaryMatrix,
    salaryColumnTotals,
    ytdSalariesTotal,
    totalCompensation,
  });
}
