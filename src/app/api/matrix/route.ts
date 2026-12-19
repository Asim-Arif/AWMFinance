import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getFiscalYearMonths, roundPKR, toNumber } from "@/lib/money";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const fy = searchParams.get("fy") || "26-27";
  const months = getFiscalYearMonths(fy);

  const [customers, allocations] = await Promise.all([
    prisma.customer.findMany({
      orderBy: [{ isActiveSla: "desc" }, { name: "asc" }],
    }),
    prisma.incomeAllocation.findMany({
      where: { coverageMonth: { in: months } },
      include: { receipt: true },
    }),
  ]);

  // Software & 10% Donation top rows
  const softwareByMonth: Record<string, number> = {};
  const donationByMonth: Record<string, number> = {};
  for (const m of months) {
    const sw = roundPKR(
      allocations
        .filter((a) => a.coverageMonth === m && a.category === "SOFTWARE")
        .reduce((s, a) => s + toNumber(a.amount), 0)
    );
    softwareByMonth[m] = sw;
    donationByMonth[m] = roundPKR(sw * 0.1);
  }

  // Customer x Month SLA/Contract matrix
  const matrixRows = customers.map((c) => {
    const byMonth: Record<string, number> = {};
    let total = 0;
    for (const m of months) {
      const amt = roundPKR(
        allocations
          .filter(
            (a) =>
              a.receipt.customerId === c.id &&
              a.coverageMonth === m &&
              (a.category === "SLA" || a.category === "MR")
          )
          .reduce((s, a) => s + toNumber(a.amount), 0)
      );
      byMonth[m] = amt;
      total = roundPKR(total + amt);
    }
    return {
      customerId: c.id,
      name: c.name,
      contractRate: toNumber(c.defaultSlaRate),
      slaEffectiveFrom: c.slaEffectiveFrom,
      isActiveSla: c.isActiveSla,
      paidThroughMonth: c.paidThroughMonth,
      byMonth,
      total,
    };
  });

  const columnTotals: Record<string, number> = {};
  for (const m of months) {
    columnTotals[m] = roundPKR(matrixRows.reduce((s, r) => s + (r.byMonth[m] || 0), 0));
  }

  return NextResponse.json({
    fy,
    months,
    softwareByMonth,
    donationByMonth,
    columnTotals,
    rows: matrixRows,
  });
}
