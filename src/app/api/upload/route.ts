import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  extractDocumentFromImage,
  verifyBankExtraction,
} from "@/lib/ai-extractor";
import {
  resolveCustomerByName,
  resolveTeamMember,
  runReconciliation,
} from "@/lib/reconcile";
import { getPreviousMonth, roundPKR } from "@/lib/money";

function normalizeCategory(raw: string): string {
  const s = raw.toUpperCase();
  if (s.includes("SOFT")) return "SOFTWARE";
  if (s.includes("VISIT")) return "VISIT";
  if (s.includes("MACH")) return "MACHINE";
  if (s.includes("MR")) return "MR";
  if (s.includes("SLA") || s.includes("CONT")) return "SLA";
  return "OTHER";
}

function normalizeExpenseCategory(name: string): string {
  const s = name.toUpperCase();
  if (s.includes("SALARY") || s.includes("SALAR")) return "SALARY";
  if (s.includes("RENT")) return "RENT";
  if (s.includes("DONAT")) return "DONATION_PAID";
  if (s.includes("LAPTOP") || s.includes("CHARGER") || s.includes("HARDW")) return "HARDWARE";
  return "OFFICE";
}

function parseDateUTC(dateStr?: string | null, fallbackMonth?: string): Date {
  if (dateStr && /^\d{4}-\d{2}-\d{2}/.test(dateStr)) {
    const d = new Date(dateStr.slice(0, 10) + "T12:00:00Z");
    if (!Number.isNaN(d.getTime())) return d;
  }
  if (fallbackMonth && /^\d{4}-\d{2}$/.test(fallbackMonth)) {
    return new Date(`${fallbackMonth}-15T12:00:00Z`);
  }
  return new Date();
}

export async function POST(req: Request) {
  try {
    const formData = await req.formData();
    const file = formData.get("file") as File | null;
    const fiscalMonth = String(formData.get("fiscalMonth") || "2026-10");

    if (!file) {
      return NextResponse.json({ error: "No image file provided" }, { status: 400 });
    }

    const bytes = await file.arrayBuffer();
    const buffer = Buffer.from(bytes);
    const base64 = buffer.toString("base64");
    const mimeType = file.type || "image/jpeg";
    const imageDataUrl = `data:${mimeType};base64,${base64}`;

    // 1. Fetch known customer names so Gemini maps handwriting accurately on first pass
    //    (exclude generic "Others / Visits" so Visit rows keep their actual party name)
    const knownCustomers = (
      await prisma.customer.findMany({ select: { name: true }, orderBy: { name: "asc" } })
    )
      .map((c) => c.name)
      .filter((name) => !/^others?\s*\/?\s*visits?$/i.test(name.trim()));

    // 2. Run Gemini Vision structured extraction
    const extracted = await extractDocumentFromImage(base64, mimeType, knownCustomers);
    const targetMonth = extracted.detectedMonth || fiscalMonth;

    let mathVerified = true;
    let mathSummary = "";
    let insertedCount = 0;
    let skippedDuplicates = 0;

    // 2. Create UploadBatch
    const batch = await prisma.uploadBatch.create({
      data: {
        fiscalMonth: targetMonth,
        sourceType: extracted.sourceType,
        fileName: file.name,
        imageDataUrl,
        rawAiJson: JSON.stringify(extracted),
        status: "PENDING_REVIEW",
      },
    });

    // 3. Persist rows by document type
    if (extracted.sourceType === "BANK_PHOTO") {
      const verified = verifyBankExtraction(extracted);
      mathVerified = verified.verified;
      mathSummary = verified.summary;

      for (const row of verified.rows) {
        const exists = await prisma.bankTransaction.findUnique({
          where: { fingerprintHash: row.fingerprintHash },
        });
        if (exists) {
          skippedDuplicates++;
          continue;
        }
        const postDate = parseDateUTC(row.postDate, targetMonth);
        const rowMonth = row.postDate.slice(0, 7);
        await prisma.bankTransaction.create({
          data: {
            uploadBatchId: batch.id,
            postDate,
            valueDate: row.valueDate ? parseDateUTC(row.valueDate, targetMonth) : null,
            description: row.description,
            chequeNo: row.chequeNo || null,
            debit: row.debit,
            credit: row.credit,
            bankBalance: row.balance,
            txType: row.txType,
            fiscalMonth: rowMonth || targetMonth,
            fingerprintHash: row.fingerprintHash,
            reconcileStatus: row.mathError ? "ANOMALY" : "NEEDS_REVIEW",
            anomalyReason: row.mathError,
          },
        });
        insertedCount++;
      }

      await prisma.uploadBatch.update({
        where: { id: batch.id },
        data: { mathVerified, mathSummary },
      });
    } else if (extracted.sourceType === "INCOME_PHOTO") {
      let updatedExisting = 0;

      for (const row of extracted.incomeRows) {
        const cust = await resolveCustomerByName(row.customer);
        const collectorId = await resolveTeamMember(row.collectedBy);
        const givenToId = await resolveTeamMember(row.givenTo);
        const cat = normalizeCategory(row.type);
        const d = parseDateUTC(row.date, targetMonth);
        const amt = roundPKR(row.amount);

        // Smart mid-month → final-sheet deduplication:
        // Match existing row in same month with same customer (or raw name), amount, and paymentMode
        const existingReceipt = await prisma.incomeReceipt.findFirst({
          where: {
            fiscalMonth: targetMonth,
            paymentMode: row.paymentMode,
            totalAmount: amt,
            OR: [
              ...(cust.customerId ? [{ customerId: cust.customerId }] : []),
              { rawCustomerName: row.customer },
            ],
          },
        });

        if (existingReceipt) {
          // Update any newly filled fields on the final sheet (e.g. Given To, Posted, Cheque #)
          await prisma.incomeReceipt.update({
            where: { id: existingReceipt.id },
            data: {
              chequeNo: existingReceipt.chequeNo || row.chequeNo || null,
              givenToId: existingReceipt.givenToId || givenToId,
              rawGivenTo: existingReceipt.rawGivenTo || row.givenTo || null,
              isPostedOnSheet: existingReceipt.isPostedOnSheet || row.isPosted,
              uploadBatchId: batch.id,
            },
          });
          skippedDuplicates++;
          updatedExisting++;
          continue;
        }

        // Build allocations (spread multi-month SLA across previous months + current month)
        const monthsCount = Math.max(1, row.monthsCount || 1);
        const perMonth = roundPKR(amt / monthsCount);
        const monthsList: string[] = [];
        let curMonth = targetMonth;
        for (let i = 0; i < monthsCount; i++) {
          monthsList.unshift(curMonth);
          curMonth = getPreviousMonth(curMonth);
        }
        const allocations = monthsList.map((m, i) => ({
          category: cat,
          amount: i === monthsCount - 1 ? roundPKR(amt - perMonth * (monthsCount - 1)) : perMonth,
          coverageMonth: m,
        }));

        await prisma.incomeReceipt.create({
          data: {
            uploadBatchId: batch.id,
            receiptDate: Number.isNaN(d.getTime()) ? new Date() : d,
            fiscalMonth: targetMonth,
            customerId: cust.customerId,
            rawCustomerName: row.customer,
            paymentMode: row.paymentMode,
            chequeNo: row.chequeNo || null,
            totalAmount: amt,
            collectedById: collectorId,
            givenToId,
            rawCollectedBy: row.collectedBy || null,
            rawGivenTo: row.givenTo || null,
            isPostedOnSheet: row.isPosted,
            confidence: row.confidence,
            notes: row.note || null,
            allocations: { create: allocations },
          },
        });
        insertedCount++;
      }

      mathSummary = `Added ${insertedCount} new income row(s)${
        updatedExisting > 0 ? ` • Merged ${updatedExisting} existing row(s)` : ""
      }${extracted.marginNotes.length ? ` • Notes: ${extracted.marginNotes.join("; ")}` : ""}`;

      await prisma.uploadBatch.update({
        where: { id: batch.id },
        data: { mathVerified: true, mathSummary },
      });
    } else if (extracted.sourceType === "EXPENSE_PHOTO") {
      let updatedExisting = 0;

      for (const row of extracted.expenseRows) {
        const paidById = await resolveTeamMember(row.paidBy);
        const d = parseDateUTC(row.date, targetMonth);
        const desc = row.description ? `${row.expense} — ${row.description}` : row.expense;
        const amt = roundPKR(row.amount);

        // Smart mid-month → final-sheet deduplication for expenses
        const existingExp = await prisma.expenseEntry.findFirst({
          where: {
            fiscalMonth: targetMonth,
            amount: amt,
            description: desc,
          },
        });

        if (existingExp) {
          await prisma.expenseEntry.update({
            where: { id: existingExp.id },
            data: {
              isPostedOnSheet: existingExp.isPostedOnSheet || row.isPosted,
              paidById: existingExp.paidById || paidById,
              uploadBatchId: batch.id,
            },
          });
          skippedDuplicates++;
          updatedExisting++;
          continue;
        }

        await prisma.expenseEntry.create({
          data: {
            uploadBatchId: batch.id,
            expenseDate: Number.isNaN(d.getTime()) ? new Date() : d,
            fiscalMonth: targetMonth,
            category: normalizeExpenseCategory(row.expense),
            description: desc,
            amount: amt,
            paymentMode: "CASH",
            paidById,
            rawPaidBy: row.paidBy || null,
            isPostedOnSheet: row.isPosted,
            confidence: row.confidence,
          },
        });
        insertedCount++;
      }

      mathSummary = `Added ${insertedCount} new expense row(s)${
        updatedExisting > 0 ? ` • Merged ${updatedExisting} existing row(s)` : ""
      }`;

      await prisma.uploadBatch.update({
        where: { id: batch.id },
        data: { mathVerified: true, mathSummary },
      });
    }

    // 4. Run 3-Way Reconciliation Engine
    await runReconciliation(targetMonth);

    return NextResponse.json({
      ok: true,
      batchId: batch.id,
      sourceType: extracted.sourceType,
      fiscalMonth: targetMonth,
      insertedCount,
      skippedDuplicates,
      mathVerified,
      mathSummary,
      marginNotes: extracted.marginNotes,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Upload failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
