import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { roundPKR } from "@/lib/money";

export async function POST(req: Request) {
  try {
    const { name, defaultSlaRate, slaEffectiveFrom, aliases, notes } = await req.json();
    const cleanName = String(name || "").trim();
    if (!cleanName) {
      return NextResponse.json({ error: "Customer name is required" }, { status: 400 });
    }

    const rate = roundPKR(Number(defaultSlaRate || 0));
    const customer = await prisma.customer.upsert({
      where: { name: cleanName },
      update: {
        defaultSlaRate: rate,
        slaEffectiveFrom: slaEffectiveFrom || null,
        isActiveSla: rate > 0,
        notes: notes || null,
      },
      create: {
        name: cleanName,
        defaultSlaRate: rate,
        slaEffectiveFrom: slaEffectiveFrom || null,
        isActiveSla: rate > 0,
        notes: notes || null,
      },
    });

    if (aliases && String(aliases).trim()) {
      const list = String(aliases)
        .split(",")
        .map((a) => a.trim())
        .filter(Boolean);
      for (const aliasName of list) {
        if (aliasName.toLowerCase() !== cleanName.toLowerCase()) {
          await prisma.customerAlias.upsert({
            where: { aliasName },
            update: { customerId: customer.id },
            create: { customerId: customer.id, aliasName },
          });
        }
      }
    }

    return NextResponse.json({ ok: true, customer });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to save customer";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
