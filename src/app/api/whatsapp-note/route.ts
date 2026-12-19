import { NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { resolveCustomerByName, resolveTeamMember } from "@/lib/reconcile";
import { roundPKR } from "@/lib/money";

const NoteActionSchema = z.object({
  paidThroughUpdates: z
    .array(
      z.object({
        customer: z.string(),
        paidThroughMonth: z.string(), // YYYY-MM
        note: z.string().nullable().optional(),
      })
    )
    .default([]),
  partnerDrawings: z
    .array(
      z.object({
        member: z.string(),
        amount: z.number(),
        paymentMode: z.enum(["CASH", "BANK"]).default("CASH"),
        note: z.string().nullable().optional(),
      })
    )
    .default([]),
  summary: z.string().default("Processed WhatsApp note"),
});

export async function POST(req: Request) {
  try {
    const { text, fiscalMonth } = await req.json();
    if (!text || !String(text).trim()) {
      return NextResponse.json({ error: "Please paste a WhatsApp note first." }, { status: 400 });
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return NextResponse.json({ error: "GEMINI_API_KEY is not configured." }, { status: 500 });
    }

    const [customers, members] = await Promise.all([
      prisma.customer.findMany({ select: { name: true }, orderBy: { name: "asc" } }),
      prisma.teamMember.findMany({ select: { name: true }, orderBy: { name: "asc" } }),
    ]);

    const currentYear = (fiscalMonth || "2026-10").slice(0, 4);
    const prompt = `You parse informal WhatsApp messages sent alongside monthly financial sheets for AWM Systems Inc. (current month: ${fiscalMonth || "2026-10"}, year: ${currentYear}).
Known customers: ${customers.map((c) => c.name).join(", ")}
Known team members: ${members.map((m) => m.name).join(", ")}

Extract any of these actions as strict JSON (no markdown fences):
1. "paidThroughUpdates": When the message says customers are already received/paid till a month (e.g. "Kami, Laser, Jimmy, Tbs all received till nov and Alitra too" -> paidThroughMonth: "${currentYear}-11" for each).
2. "partnerDrawings": When the message mentions cash/bank handed to a partner/member (e.g. "Cash Imran 50k" -> member: "Imran", amount: 50000, paymentMode: "CASH").

Return JSON:
{
  "paidThroughUpdates": [{ "customer": string, "paidThroughMonth": "YYYY-MM", "note": string|null }],
  "partnerDrawings": [{ "member": string, "amount": number, "paymentMode": "CASH"|"BANK", "note": string|null }],
  "summary": string
}

WhatsApp message:
"""
${String(text).trim()}
"""`;

    const ai = new GoogleGenAI({ apiKey });
    const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
    const resp = await ai.models.generateContent({
      model,
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      config: { responseMimeType: "application/json", temperature: 0.1 },
    });

    const cleaned = (resp.text || "").replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
    const parsed = NoteActionSchema.parse(JSON.parse(cleaned));

    const applied: string[] = [];

    for (const u of parsed.paidThroughUpdates) {
      const resolved = await resolveCustomerByName(u.customer);
      if (resolved.customerId) {
        await prisma.customer.update({
          where: { id: resolved.customerId },
          data: {
            paidThroughMonth: u.paidThroughMonth,
            notes: u.note || `Prepaid through ${u.paidThroughMonth} (WhatsApp note)`,
          },
        });
        applied.push(`${resolved.matchedName} → paid till ${u.paidThroughMonth}`);
      } else {
        // Create customer record if brand new so it's tracked
        const created = await prisma.customer.create({
          data: {
            name: u.customer,
            defaultSlaRate: 0,
            isActiveSla: true,
            paidThroughMonth: u.paidThroughMonth,
            notes: u.note || `Prepaid through ${u.paidThroughMonth} (WhatsApp note)`,
          },
        });
        applied.push(`${created.name} (new) → paid till ${u.paidThroughMonth}`);
      }
    }

    for (const d of parsed.partnerDrawings) {
      const memberId = await resolveTeamMember(d.member);
      if (memberId) {
        await prisma.partnerDrawing.create({
          data: {
            entryDate: new Date(`${fiscalMonth || "2026-10"}-15T12:00:00Z`),
            fiscalMonth: fiscalMonth || "2026-10",
            memberId,
            amount: roundPKR(d.amount),
            paymentMode: d.paymentMode,
            notes: d.note || "From WhatsApp note",
          },
        });
        applied.push(`Drawing: ${d.member} Rs. ${d.amount.toLocaleString("en-PK")}`);
      }
    }

    return NextResponse.json({
      ok: true,
      summary: applied.length > 0 ? applied.join(" • ") : parsed.summary,
      appliedCount: applied.length,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to process WhatsApp note";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
