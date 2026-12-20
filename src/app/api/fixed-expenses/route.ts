import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { roundPKR, toNumber } from "@/lib/money";

export async function GET() {
  const items = await prisma.fixedMonthlyExpense.findMany({
    orderBy: [{ sortOrder: "asc" }, { category: "desc" }, { amount: "desc" }],
  });
  const totalActive = roundPKR(
    items.filter((i) => i.isActive).reduce((s, i) => s + toNumber(i.amount), 0)
  );
  return NextResponse.json({
    items: items.map((i) => ({
      ...i,
      amount: toNumber(i.amount),
    })),
    totalActive,
  });
}

export async function POST(req: Request) {
  try {
    const { name, category, amount, paymentMode } = await req.json();
    const cleanName = String(name || "").trim();
    if (!cleanName) {
      return NextResponse.json({ error: "Name is required" }, { status: 400 });
    }
    const item = await prisma.fixedMonthlyExpense.create({
      data: {
        name: cleanName,
        category: category || "OFFICE",
        amount: roundPKR(Number(amount || 0)),
        paymentMode: paymentMode || "CASH",
        isActive: true,
      },
    });
    return NextResponse.json({ ok: true, item });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to add fixed expense";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  try {
    const { id, name, category, amount, paymentMode, isActive } = await req.json();
    await prisma.fixedMonthlyExpense.update({
      where: { id: Number(id) },
      data: {
        ...(name !== undefined ? { name: String(name).trim() } : {}),
        ...(category !== undefined ? { category } : {}),
        ...(amount !== undefined ? { amount: roundPKR(Number(amount)) } : {}),
        ...(paymentMode !== undefined ? { paymentMode } : {}),
        ...(isActive !== undefined ? { isActive: Boolean(isActive) } : {}),
      },
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to update fixed expense";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    const { id } = await req.json();
    await prisma.fixedMonthlyExpense.delete({ where: { id: Number(id) } });
    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to delete fixed expense";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
