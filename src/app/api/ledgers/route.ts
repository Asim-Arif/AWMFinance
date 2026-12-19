import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { roundPKR, toNumber } from "@/lib/money";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const month = searchParams.get("month");

  const [bankTxs, sdProjects, customers, pendingSoftware] = await Promise.all([
    prisma.bankTransaction.findMany({
      where: month && month !== "ALL" ? { fiscalMonth: month } : undefined,
      include: { customer: true },
      orderBy: [{ postDate: "desc" }, { id: "desc" }],
      take: 250,
    }),
    prisma.sdProject.findMany({
      include: { allocations: true, partyCustomer: true },
      orderBy: [{ status: "asc" }, { id: "desc" }],
    }),
    prisma.customer.findMany({
      include: { aliases: true },
      orderBy: { name: "asc" },
    }),
    prisma.incomeAllocation.findMany({
      where: { category: "SOFTWARE", sdProjectId: null },
      include: {
        receipt: { include: { customer: true } },
      },
      orderBy: { id: "desc" },
    }),
  ]);

  const enrichedProjects = sdProjects.map((p) => {
    const appRecovered = p.allocations.reduce((s, a) => s + toNumber(a.amount), 0);
    const totalRecovered = roundPKR(toNumber(p.recoveredBase) + appRecovered);
    const netAmount = roundPKR(toNumber(p.netAmount));
    const balance = roundPKR(netAmount - totalRecovered);
    return {
      id: p.id,
      orderNo: p.orderNo,
      partyName: p.partyName,
      projectType: p.projectType,
      description: p.description,
      netAmount,
      totalRecovered,
      balance,
      startMonth: p.startMonth,
      developer: p.developer,
      status: balance <= 0 && netAmount > 0 ? "COMPLETED" : p.status,
    };
  });

  const pendingSoftwarePayments = pendingSoftware.map((a) => ({
    allocationId: a.id,
    receiptId: a.receiptId,
    partyName: a.receipt.customer?.name || a.receipt.rawCustomerName,
    amount: roundPKR(toNumber(a.amount)),
    coverageMonth: a.coverageMonth,
    receiptDate: a.receipt.receiptDate.toISOString().slice(0, 10),
    paymentMode: a.receipt.paymentMode,
  }));

  return NextResponse.json({
    bankTxs,
    sdProjects: enrichedProjects,
    pendingSoftwarePayments,
    customers,
  });
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { action } = body;

    if (action === "LINK_SD_PAYMENT") {
      const { allocationId, sdProjectId } = body;
      await prisma.incomeAllocation.update({
        where: { id: Number(allocationId) },
        data: { sdProjectId: Number(sdProjectId) },
      });

      // Auto-mark project COMPLETED if fully recovered
      const proj = await prisma.sdProject.findUnique({
        where: { id: Number(sdProjectId) },
        include: { allocations: true },
      });
      if (proj) {
        const totalRec = roundPKR(
          toNumber(proj.recoveredBase) +
            proj.allocations.reduce((s, a) => s + toNumber(a.amount), 0)
        );
        if (toNumber(proj.netAmount) - totalRec <= 0 && toNumber(proj.netAmount) > 0) {
          await prisma.sdProject.update({
            where: { id: proj.id },
            data: { status: "COMPLETED" },
          });
        }
      }
      return NextResponse.json({ ok: true });
    }

    if (action === "CREATE_SD_PROJECT") {
      const { partyName, description, netAmount, startMonth, developer, linkAllocationId } = body;
      const amt = roundPKR(Number(netAmount || 0));
      const orderNo = `SD-${Date.now().toString().slice(-6)}`;
      const project = await prisma.sdProject.create({
        data: {
          orderNo,
          partyName: String(partyName || "").trim(),
          description: String(description || "Software Project").trim(),
          projectAmount: amt,
          netAmount: amt,
          recoveredBase: 0,
          startMonth: startMonth || null,
          developer: developer || null,
          status: "ACTIVE",
        },
      });

      if (linkAllocationId) {
        await prisma.incomeAllocation.update({
          where: { id: Number(linkAllocationId) },
          data: { sdProjectId: project.id },
        });
        const linked = await prisma.incomeAllocation.findUnique({
          where: { id: Number(linkAllocationId) },
        });
        if (linked && amt > 0 && amt - toNumber(linked.amount) <= 0) {
          await prisma.sdProject.update({
            where: { id: project.id },
            data: { status: "COMPLETED" },
          });
        }
      }

      return NextResponse.json({ ok: true, project });
    }

    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to update SD ledger";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
