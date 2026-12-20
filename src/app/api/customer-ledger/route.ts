import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  getFiscalYear,
  getFiscalYearMonths,
  normalizeName,
  roundPKR,
  toNumber,
} from "@/lib/money";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const customerIdParam = searchParams.get("customerId");
  const throughMonth = searchParams.get("throughMonth") || "2026-10";
  const fy = searchParams.get("fy") || getFiscalYear(throughMonth);
  const fyMonths = getFiscalYearMonths(fy);

  const customers = await prisma.customer.findMany({
    include: { aliases: true },
    orderBy: [{ isActiveSla: "desc" }, { name: "asc" }],
  });

  if (customers.length === 0) {
    return NextResponse.json({ customers: [], selected: null });
  }

  const selectedId = customerIdParam ? Number(customerIdParam) : customers[0].id;
  const customer = customers.find((c) => c.id === selectedId) || customers[0];

  // Fetch all receipts, allocations, bank txs, and SD projects for this customer
  const [receipts, allSdProjects] = await Promise.all([
    prisma.incomeReceipt.findMany({
      where: { customerId: customer.id },
      include: {
        allocations: { include: { sdProject: true } },
        linkedBankTx: true,
      },
      orderBy: [{ receiptDate: "desc" }, { id: "desc" }],
    }),
    prisma.sdProject.findMany({
      include: { allocations: true },
      orderBy: [{ status: "asc" }, { id: "desc" }],
    }),
  ]);

  // Match SD projects by partyCustomerId OR normalized name / alias match
  const matchNames = new Set<string>([
    normalizeName(customer.name),
    ...customer.aliases.map((a) => normalizeName(a.aliasName)),
  ]);
  const customerSdProjects = allSdProjects
    .filter((p) => {
      if (p.partyCustomerId === customer.id) return true;
      const pn = normalizeName(p.partyName);
      if (!pn) return false;
      for (const mn of matchNames) {
        if (mn.length >= 3 && (pn === mn || pn.includes(mn) || mn.includes(pn))) {
          return true;
        }
      }
      return false;
    })
    .map((p) => {
      const appRec = p.allocations.reduce((s, a) => s + toNumber(a.amount), 0);
      const totalRecovered = roundPKR(toNumber(p.recoveredBase) + appRec);
      const netAmount = roundPKR(toNumber(p.netAmount));
      const balance = Math.max(0, roundPKR(netAmount - totalRecovered));
      return {
        id: p.id,
        orderNo: p.orderNo,
        partyName: p.partyName,
        description: p.description,
        netAmount,
        totalRecovered,
        balance,
        startMonth: p.startMonth,
        developer: p.developer,
        status: balance <= 0 && netAmount > 0 ? "COMPLETED" : p.status,
      };
    });

  // Compute Pending SLA months in current FY up through `throughMonth`
  const throughIdx = fyMonths.indexOf(throughMonth);
  const elapsedMonths = throughIdx >= 0 ? fyMonths.slice(0, throughIdx + 1) : fyMonths.slice(0, 4);
  const slaRate = roundPKR(toNumber(customer.defaultSlaRate));

  const slaPaidByMonth: Record<string, number> = {};
  for (const r of receipts) {
    for (const a of r.allocations) {
      if (a.category === "SLA" || a.category === "MR") {
        slaPaidByMonth[a.coverageMonth] = roundPKR(
          (slaPaidByMonth[a.coverageMonth] || 0) + toNumber(a.amount)
        );
      }
    }
  }

  const pendingSlaMonths: Array<{
    month: string;
    expected: number;
    paid: number;
    pending: number;
    status: "UNPAID" | "PARTIAL";
  }> = [];

  if (customer.isActiveSla && slaRate > 0) {
    for (const m of elapsedMonths) {
      // Skip months before slaEffectiveFrom if customer joined mid-FY (only when no payment exists)
      const paid = slaPaidByMonth[m] || 0;
      const isPrepaid = Boolean(customer.paidThroughMonth && m <= customer.paidThroughMonth);
      if (isPrepaid) continue;

      const expected =
        customer.slaEffectiveFrom && m < customer.slaEffectiveFrom && paid > 0
          ? paid // Historical rate before revision
          : slaRate;

      if (paid === 0) {
        pendingSlaMonths.push({ month: m, expected, paid: 0, pending: expected, status: "UNPAID" });
      } else if (paid < expected - 1) {
        pendingSlaMonths.push({
          month: m,
          expected,
          paid,
          pending: roundPKR(expected - paid),
          status: "PARTIAL",
        });
      }
    }
  }

  // Totals
  let totalReceivedFy = 0;
  let totalSlaReceivedFy = 0;
  let totalSoftwareReceivedFy = 0;
  let totalOtherReceivedFy = 0;

  for (const r of receipts) {
    if (!fyMonths.includes(r.fiscalMonth)) continue;
    for (const a of r.allocations) {
      const amt = toNumber(a.amount);
      totalReceivedFy = roundPKR(totalReceivedFy + amt);
      if (a.category === "SLA" || a.category === "MR") totalSlaReceivedFy = roundPKR(totalSlaReceivedFy + amt);
      else if (a.category === "SOFTWARE") totalSoftwareReceivedFy = roundPKR(totalSoftwareReceivedFy + amt);
      else totalOtherReceivedFy = roundPKR(totalOtherReceivedFy + amt);
    }
  }

  const pendingSlaTotal = roundPKR(pendingSlaMonths.reduce((s, p) => s + p.pending, 0));
  const sdReceivableTotal = roundPKR(customerSdProjects.reduce((s, p) => s + p.balance, 0));
  const totalPendingDue = roundPKR(pendingSlaTotal + sdReceivableTotal);

  return NextResponse.json({
    fy,
    throughMonth,
    customers: customers.map((c) => ({
      id: c.id,
      name: c.name,
      defaultSlaRate: toNumber(c.defaultSlaRate),
      isActiveSla: c.isActiveSla,
    })),
    selected: {
      id: customer.id,
      name: customer.name,
      defaultSlaRate: slaRate,
      slaEffectiveFrom: customer.slaEffectiveFrom,
      isActiveSla: customer.isActiveSla,
      paidThroughMonth: customer.paidThroughMonth,
      aliases: customer.aliases.map((a) => a.aliasName),
      notes: customer.notes,
    },
    totals: {
      totalReceivedFy,
      totalSlaReceivedFy,
      totalSoftwareReceivedFy,
      totalOtherReceivedFy,
      pendingSlaTotal,
      sdReceivableTotal,
      totalPendingDue,
    },
    pendingSlaMonths,
    sdProjects: customerSdProjects,
    receivings: receipts.map((r) => ({
      id: r.id,
      receiptDate: r.receiptDate.toISOString().slice(0, 10),
      fiscalMonth: r.fiscalMonth,
      paymentMode: r.paymentMode,
      chequeNo: r.chequeNo,
      totalAmount: toNumber(r.totalAmount),
      reconcileStatus: r.reconcileStatus,
      notes: r.notes,
      allocations: r.allocations.map((a) => ({
        id: a.id,
        category: a.category,
        amount: toNumber(a.amount),
        coverageMonth: a.coverageMonth,
        sdProjectName: a.sdProject ? `${a.sdProject.description}` : null,
      })),
    })),
  });
}
