import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getFiscalYear, getFiscalYearMonths, roundPKR, toNumber } from "@/lib/money";

const MONTHLY_SALARY = 230000;
const MONTHLY_ARISTOCRAT = 75000;
const MONTHLY_AI_SUB = 7500;
const ASIM_SHARE_PCT = 37.5;

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const throughMonth = searchParams.get("throughMonth") || "2026-10";
  const fy = searchParams.get("fy") || getFiscalYear(throughMonth);
  const fyMonths = getFiscalYearMonths(fy);

  // Number of months elapsed in FY through selected month (e.g. Jul..Oct = 4)
  const idx = fyMonths.indexOf(throughMonth);
  const monthsElapsed = idx >= 0 ? idx + 1 : 4;

  const [payouts, allocations, expenses] = await Promise.all([
    prisma.asimPayout.findMany({
      where: { fiscalYear: fy },
      orderBy: [{ entryDate: "asc" }, { id: "asc" }],
    }),
    prisma.incomeAllocation.findMany({
      where: { receipt: { fiscalMonth: { in: fyMonths } } },
    }),
    prisma.expenseEntry.findMany({
      where: { fiscalMonth: { in: fyMonths }, category: { not: "DONATION_PAID" } },
    }),
  ]);

  // Compute Asim's live FY Profit Share (37.5% of Distributable Profit)
  const totalContract = roundPKR(
    allocations
      .filter((a) => a.category === "SLA" || a.category === "MR")
      .reduce((s, a) => s + toNumber(a.amount), 0)
  );
  const totalSoftware = roundPKR(
    allocations
      .filter((a) => a.category === "SOFTWARE")
      .reduce((s, a) => s + toNumber(a.amount), 0)
  );
  const totalOther = roundPKR(
    allocations
      .filter((a) => !["SLA", "MR", "SOFTWARE"].includes(a.category))
      .reduce((s, a) => s + toNumber(a.amount), 0)
  );
  const totalExpenses = roundPKR(expenses.reduce((s, e) => s + toNumber(e.amount), 0));
  const donationAccrued = roundPKR(totalSoftware * 0.1);
  const profitForDistribution = roundPKR(
    totalContract + totalSoftware + totalOther - totalExpenses - donationAccrued
  );
  const grossShare = roundPKR((profitForDistribution * ASIM_SHARE_PCT) / 100);

  // Accrued entitlements through `throughMonth`
  const accruedSalary = roundPKR(monthsElapsed * MONTHLY_SALARY);
  const accruedAristocrat = roundPKR(monthsElapsed * MONTHLY_ARISTOCRAT);
  const accruedAiSub = roundPKR(monthsElapsed * MONTHLY_AI_SUB);

  // Already received across payouts
  const receivedSalary = roundPKR(payouts.reduce((s, p) => s + toNumber(p.salaryPart), 0));
  const receivedAristocrat = roundPKR(payouts.reduce((s, p) => s + toNumber(p.aristocratPart), 0));
  const receivedAiSub = roundPKR(payouts.reduce((s, p) => s + toNumber(p.aiSubPart), 0));
  const receivedShare = roundPKR(payouts.reduce((s, p) => s + toNumber(p.sharePart), 0));
  const totalReceived = roundPKR(payouts.reduce((s, p) => s + toNumber(p.totalAmount), 0));

  const pendingSalary = Math.max(0, roundPKR(accruedSalary - receivedSalary));
  const pendingAristocrat = Math.max(0, roundPKR(accruedAristocrat - receivedAristocrat));
  const pendingAiSub = Math.max(0, roundPKR(accruedAiSub - receivedAiSub));
  const pendingShare = roundPKR(grossShare - receivedShare);
  const totalPending = roundPKR(pendingSalary + pendingAristocrat + pendingAiSub + pendingShare);

  return NextResponse.json({
    fy,
    throughMonth,
    monthsElapsed,
    rates: {
      salary: MONTHLY_SALARY,
      aristocrat: MONTHLY_ARISTOCRAT,
      aiSub: MONTHLY_AI_SUB,
      sharePct: ASIM_SHARE_PCT,
    },
    entitlements: {
      accruedSalary,
      accruedAristocrat,
      accruedAiSub,
      grossShare,
      receivedSalary,
      receivedAristocrat,
      receivedAiSub,
      receivedShare,
      totalReceived,
      pendingSalary,
      pendingAristocrat,
      pendingAiSub,
      pendingShare,
      totalPending,
    },
    payouts: payouts.map((p) => ({
      id: p.id,
      entryDate: p.entryDate.toISOString().slice(0, 10),
      fiscalMonth: p.fiscalMonth,
      totalAmount: toNumber(p.totalAmount),
      description: p.description,
      salaryPart: toNumber(p.salaryPart),
      aristocratPart: toNumber(p.aristocratPart),
      aiSubPart: toNumber(p.aiSubPart),
      sharePart: toNumber(p.sharePart),
    })),
  });
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const {
      entryDate,
      totalAmount,
      description,
      salaryPart,
      aristocratPart,
      aiSubPart,
      sharePart,
      paymentMode,
    } = body;
    const mode = paymentMode === "BANK" ? "BANK" : "CASH";

    const total = roundPKR(Number(totalAmount || 0));
    const sal = roundPKR(Number(salaryPart || 0));
    const ari = roundPKR(Number(aristocratPart || 0));
    const ai = roundPKR(Number(aiSubPart || 0));
    const shr = roundPKR(Number(sharePart || 0));

    if (total <= 0) {
      return NextResponse.json({ error: "Total amount must be greater than 0." }, { status: 400 });
    }
    if (Math.abs(roundPKR(sal + ari + ai + shr) - total) > 0.05) {
      return NextResponse.json(
        { error: "Waterfall buckets (Salaries + Aristocrat + AI Sub + Share) must equal Total Amount." },
        { status: 400 }
      );
    }

    const isoDate = entryDate && /^\d{4}-\d{2}-\d{2}/.test(entryDate)
      ? entryDate.slice(0, 10)
      : new Date().toISOString().slice(0, 10);
    const fiscalMonth = isoDate.slice(0, 7);
    const fiscalYear = getFiscalYear(fiscalMonth);
    const dt = new Date(`${isoDate}T12:00:00Z`);

    // Auto-sync the Share portion to Asim's PartnerDrawing (Asim - Taken)
    let linkedDrawingId: number | null = null;
    if (shr > 0) {
      const asim = await prisma.teamMember.upsert({
        where: { name: "Asim" },
        update: {},
        create: { name: "Asim", role: "PARTNER", defaultSalary: MONTHLY_SALARY },
      });
      const drawing = await prisma.partnerDrawing.create({
        data: {
          entryDate: dt,
          fiscalMonth,
          memberId: asim.id,
          amount: shr,
          paymentMode: mode,
          notes: `Asim Share from My Account: ${String(description || "").slice(0, 100)}`,
        },
      });
      linkedDrawingId = drawing.id;
    }

    const payout = await prisma.asimPayout.create({
      data: {
        entryDate: dt,
        fiscalYear,
        fiscalMonth,
        totalAmount: total,
        description: String(description || "Payout Received").trim(),
        salaryPart: sal,
        aristocratPart: ari,
        aiSubPart: ai,
        sharePart: shr,
        linkedDrawingId,
      },
    });

    return NextResponse.json({ ok: true, payout });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to save payout";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    const { id } = await req.json();
    const existing = await prisma.asimPayout.findUnique({ where: { id: Number(id) } });
    if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });

    if (existing.linkedDrawingId) {
      await prisma.partnerDrawing.deleteMany({ where: { id: existing.linkedDrawingId } });
    }
    await prisma.asimPayout.delete({ where: { id: existing.id } });
    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to delete payout";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
