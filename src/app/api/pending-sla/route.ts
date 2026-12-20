import { NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { prisma } from "@/lib/prisma";
import {
  formatFiscalMonth,
  getFiscalYear,
  getFiscalYearMonths,
  roundPKR,
  toNumber,
} from "@/lib/money";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const throughMonth = searchParams.get("throughMonth") || "2026-10";
  const fy = searchParams.get("fy") || getFiscalYear(throughMonth);
  const format = searchParams.get("format") || "json";

  const fyMonths = getFiscalYearMonths(fy);
  const idx = fyMonths.indexOf(throughMonth);
  const elapsedMonths = idx >= 0 ? fyMonths.slice(0, idx + 1) : fyMonths;

  const [customers, allocations] = await Promise.all([
    prisma.customer.findMany({
      where: { isActiveSla: true, defaultSlaRate: { gt: 0 } },
      orderBy: { name: "asc" },
    }),
    prisma.incomeAllocation.findMany({
      where: {
        coverageMonth: { in: elapsedMonths },
        category: { in: ["SLA", "MR"] },
      },
      include: { receipt: { select: { customerId: true } } },
    }),
  ]);

  // Map customerId -> month -> paid amount
  const paidMap = new Map<number, Record<string, number>>();
  for (const a of allocations) {
    const cid = a.receipt.customerId;
    if (!cid) continue;
    if (!paidMap.has(cid)) paidMap.set(cid, {});
    const rec = paidMap.get(cid)!;
    rec[a.coverageMonth] = roundPKR((rec[a.coverageMonth] || 0) + toNumber(a.amount));
  }

  let totalExpectedAll = 0;
  let totalCollectedAll = 0;

  const items: Array<{
    customerId: number;
    name: string;
    monthlyRate: number;
    pendingMonths: Array<{ month: string; label: string; expected: number; paid: number; pending: number }>;
    pendingMonthsCount: number;
    totalPending: number;
    totalPaidInPeriod: number;
  }> = [];

  for (const c of customers) {
    const rate = roundPKR(toNumber(c.defaultSlaRate));
    const cPaid = paidMap.get(c.id) || {};
    const pendingMonths: Array<{
      month: string;
      label: string;
      expected: number;
      paid: number;
      pending: number;
    }> = [];
    let totalPaidInPeriod = 0;

    for (const m of elapsedMonths) {
      const paid = cPaid[m] || 0;
      totalPaidInPeriod = roundPKR(totalPaidInPeriod + paid);

      // Skip prepaid months
      if (c.paidThroughMonth && m <= c.paidThroughMonth) {
        totalExpectedAll = roundPKR(totalExpectedAll + rate);
        totalCollectedAll = roundPKR(totalCollectedAll + rate);
        continue;
      }

      const expected =
        c.slaEffectiveFrom && m < c.slaEffectiveFrom && paid > 0 ? paid : rate;
      totalExpectedAll = roundPKR(totalExpectedAll + expected);
      totalCollectedAll = roundPKR(totalCollectedAll + Math.min(paid, expected));

      if (paid < expected - 1) {
        pendingMonths.push({
          month: m,
          label: formatFiscalMonth(m),
          expected,
          paid,
          pending: roundPKR(expected - paid),
        });
      }
    }

    const totalPending = roundPKR(pendingMonths.reduce((s, p) => s + p.pending, 0));
    if (totalPending > 0) {
      items.push({
        customerId: c.id,
        name: c.name,
        monthlyRate: rate,
        pendingMonths,
        pendingMonthsCount: pendingMonths.length,
        totalPending,
        totalPaidInPeriod,
      });
    }
  }

  items.sort((a, b) => b.totalPending - a.totalPending || a.name.localeCompare(b.name));

  const totalPendingAmount = roundPKR(items.reduce((s, i) => s + i.totalPending, 0));
  const totalUnpaidCustomerMonths = items.reduce((s, i) => s + i.pendingMonthsCount, 0);
  const collectionRatePct =
    totalExpectedAll > 0 ? Math.round((totalCollectedAll / totalExpectedAll) * 1000) / 10 : 100;

  if (format === "xlsx") {
    const wb = XLSX.utils.book_new();
    const sheetRows = [
      [`AWM Systems Inc. — Pending SLA Report (FY ${fy} through ${formatFiscalMonth(elapsedMonths[elapsedMonths.length - 1])})`],
      [],
      ["#", "Customer", "Monthly SLA (PKR)", "Pending Months", "Months Count", "Total Pending (PKR)"],
      ...items.map((item, i) => [
        i + 1,
        item.name,
        item.monthlyRate,
        item.pendingMonths.map((pm) => pm.label).join(", "),
        item.pendingMonthsCount,
        item.totalPending,
      ]),
      [],
      ["", "TOTAL", "", "", totalUnpaidCustomerMonths, totalPendingAmount],
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sheetRows), `Pending_SLA_${fy}`);
    const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
    return new NextResponse(buffer, {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="AWM_Pending_SLA_FY${fy}_${throughMonth}.xlsx"`,
      },
    });
  }

  return NextResponse.json({
    fy,
    throughMonth: elapsedMonths[elapsedMonths.length - 1],
    elapsedMonths,
    summary: {
      customersWithPending: items.length,
      totalActiveSlaCustomers: customers.length,
      totalPendingAmount,
      totalUnpaidCustomerMonths,
      collectionRatePct,
    },
    items,
  });
}
