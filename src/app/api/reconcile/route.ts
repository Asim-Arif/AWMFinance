import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getMonthlyFinancialSummary, runReconciliation } from "@/lib/reconcile";
import { getFiscalYear, getNextMonth, roundPKR } from "@/lib/money";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const month = searchParams.get("month") || "2026-10";

  const [batches, bankTxs, receipts, expenses, drawings, customers, sdProjects, teamMembers, summary, lockedClosings] =
    await Promise.all([
      prisma.uploadBatch.findMany({
        where: { fiscalMonth: month },
        orderBy: { createdAt: "desc" },
      }),
      prisma.bankTransaction.findMany({
        where: { fiscalMonth: month },
        include: {
          customer: true,
          incomeReceipts: {
            include: { allocations: { select: { id: true, category: true } } },
          },
        },
        orderBy: { postDate: "asc" },
      }),
      prisma.incomeReceipt.findMany({
        where: { fiscalMonth: month },
        include: {
          customer: true,
          collectedBy: true,
          givenTo: true,
          allocations: { include: { sdProject: true } },
          linkedBankTx: true,
        },
        orderBy: { receiptDate: "asc" },
      }),
      prisma.expenseEntry.findMany({
        where: { fiscalMonth: month },
        include: { paidBy: true },
        orderBy: { expenseDate: "asc" },
      }),
      prisma.partnerDrawing.findMany({
        where: { fiscalMonth: month },
        include: { member: true },
        orderBy: { entryDate: "asc" },
      }),
      prisma.customer.findMany({ orderBy: { name: "asc" } }),
      prisma.sdProject.findMany({
        where: { status: "ACTIVE" },
        orderBy: { id: "desc" },
      }),
      prisma.teamMember.findMany({ orderBy: { name: "asc" } }),
      getMonthlyFinancialSummary(month),
      prisma.monthlyClosing.findMany({
        where: { isLocked: true },
        select: { fiscalMonth: true },
      }),
    ]);

  return NextResponse.json({
    month,
    summary,
    batches,
    bankTxs,
    receipts,
    expenses,
    drawings,
    customers,
    sdProjects,
    teamMembers,
    lockedMonths: lockedClosings.map((c) => c.fiscalMonth),
  });
}

export async function PATCH(req: Request) {
  try {
    const body = await req.json();
    const { action, fiscalMonth } = body;

    if (action === "UNLOCK_MONTH" && fiscalMonth) {
      await prisma.monthlyClosing.updateMany({
        where: { fiscalMonth },
        data: { isLocked: false },
      });
      return NextResponse.json({ ok: true });
    }

    // Prevent accidental edits to a locked month (allow audit checkmarks anytime)
    if (fiscalMonth && action !== "LOCK_MONTH" && action !== "TOGGLE_AUDITED") {
      const closing = await prisma.monthlyClosing.findUnique({ where: { fiscalMonth } });
      if (closing?.isLocked) {
        return NextResponse.json(
          { error: "This month is locked. Unlock it on Monthly Closing to make changes." },
          { status: 403 }
        );
      }
    }

    if (action === "TOGGLE_AUDITED") {
      const { itemType, id, isAudited } = body;
      const val = Boolean(isAudited);
      if (itemType === "INCOME") {
        await prisma.incomeReceipt.update({ where: { id: Number(id) }, data: { isAudited: val } });
      } else if (itemType === "BANK") {
        await prisma.bankTransaction.update({ where: { id: Number(id) }, data: { isAudited: val } });
      } else if (itemType === "EXPENSE") {
        await prisma.expenseEntry.update({ where: { id: Number(id) }, data: { isAudited: val } });
      } else {
        return NextResponse.json({ error: "Invalid itemType" }, { status: 400 });
      }
      return NextResponse.json({ ok: true, isAudited: val });
    }

    if (action === "RUN_RECONCILE" && fiscalMonth) {
      await runReconciliation(fiscalMonth);
      return NextResponse.json({ ok: true });
    }

    if (action === "UPDATE_BANK_TX") {
      const { id, customerId, txType, targetFiscalMonth, note, reconcileStatus, category } = body;

      if (targetFiscalMonth) {
        const targetClosing = await prisma.monthlyClosing.findUnique({
          where: { fiscalMonth: targetFiscalMonth },
        });
        if (targetClosing?.isLocked) {
          return NextResponse.json(
            {
              error: `Cannot move row into ${targetFiscalMonth} because that month is locked. Unlock it on Monthly Closing first.`,
            },
            { status: 403 }
          );
        }
      }

      const updated = await prisma.bankTransaction.update({
        where: { id },
        data: {
          ...(customerId !== undefined ? { customerId: customerId || null } : {}),
          ...(txType ? { txType } : {}),
          ...(targetFiscalMonth ? { fiscalMonth: targetFiscalMonth } : {}),
          ...(note !== undefined ? { note } : {}),
          ...(reconcileStatus ? { reconcileStatus, anomalyReason: reconcileStatus === "MATCHED" ? null : undefined } : {}),
        },
        include: { customer: true, incomeReceipts: { include: { allocations: true } } },
      });

      // When Talli month changes, auto-run matching on the target month so it pairs with any existing paper receipt without duplicating it
      if (targetFiscalMonth) {
        await runReconciliation(targetFiscalMonth);
        return NextResponse.json({ ok: true });
      }

      const creditAmt = roundPKR(Number(updated.credit));
      const chosenCategory = category || "SLA";

      // If user explicitly changed category on an already-linked Bank receipt, update its allocation!
      if (category && updated.incomeReceipts.length > 0) {
        const rec = updated.incomeReceipts[0];
        if (rec.allocations.length > 0) {
          await prisma.incomeAllocation.update({
            where: { id: rec.allocations[0].id },
            data: { category: chosenCategory },
          });
        }
      } else if (
        (updated.reconcileStatus === "MATCHED" || category) &&
        updated.customerId &&
        creditAmt > 0 &&
        updated.txType !== "RETURN" &&
        updated.incomeReceipts.length === 0
      ) {
        await prisma.incomeReceipt.create({
          data: {
            receiptDate: updated.postDate,
            fiscalMonth: updated.fiscalMonth,
            customerId: updated.customerId,
            rawCustomerName: updated.customer?.name || "Bank Deposit",
            paymentMode: updated.chequeNo ? "CHEQUE" : "ONLINE",
            chequeNo: updated.chequeNo,
            totalAmount: creditAmt,
            rawGivenTo: "Bank",
            isPostedOnSheet: false,
            linkedBankTxId: updated.id,
            reconcileStatus: "MATCHED",
            notes: "Auto-created from Bank Statement entry",
            allocations: {
              create: {
                category: chosenCategory,
                amount: creditAmt,
                coverageMonth: updated.fiscalMonth,
              },
            },
          },
        });
      }

      return NextResponse.json({ ok: true });
    }

    if (action === "CREATE_RECEIPT_FROM_BANK") {
      const { id, category } = body;
      const bankTx = await prisma.bankTransaction.findUnique({
        where: { id: Number(id) },
        include: { customer: true, incomeReceipts: true },
      });
      if (!bankTx) {
        return NextResponse.json({ error: "Bank transaction not found." }, { status: 404 });
      }
      if (bankTx.incomeReceipts.length > 0) {
        return NextResponse.json({ ok: true, alreadyLinked: true });
      }
      const creditAmt = roundPKR(Number(bankTx.credit));
      if (creditAmt <= 0 || bankTx.txType === "RETURN") {
        return NextResponse.json({ error: "Only positive bank credits can create an income receipt." }, { status: 400 });
      }
      await prisma.incomeReceipt.create({
        data: {
          receiptDate: bankTx.postDate,
          fiscalMonth: bankTx.fiscalMonth,
          customerId: bankTx.customerId || null,
          rawCustomerName: bankTx.customer?.name || bankTx.note || "Bank Deposit",
          paymentMode: bankTx.chequeNo ? "CHEQUE" : "ONLINE",
          chequeNo: bankTx.chequeNo,
          totalAmount: creditAmt,
          rawGivenTo: "Bank",
          isPostedOnSheet: false,
          linkedBankTxId: bankTx.id,
          reconcileStatus: "MATCHED",
          notes: "Created from Bank Statement entry",
          allocations: {
            create: {
              category: category || "SLA",
              amount: creditAmt,
              coverageMonth: bankTx.fiscalMonth,
            },
          },
        },
      });
      await prisma.bankTransaction.update({
        where: { id: bankTx.id },
        data: { reconcileStatus: "MATCHED", anomalyReason: null },
      });
      return NextResponse.json({ ok: true });
    }

    if (action === "UPDATE_SLA_RATE") {
      const { receiptId, customerId, newRate } = body;
      if (customerId && newRate !== undefined) {
        await prisma.customer.update({
          where: { id: Number(customerId) },
          data: {
            defaultSlaRate: roundPKR(Number(newRate)),
            slaEffectiveFrom: fiscalMonth || null,
            isActiveSla: true,
          },
        });
      }
      if (receiptId) {
        await prisma.incomeReceipt.update({
          where: { id: Number(receiptId) },
          data: { reconcileStatus: "MATCHED", anomalyReason: null },
        });
      }
      return NextResponse.json({ ok: true });
    }

    if (action === "UPDATE_RECEIPT") {
      const { id, customerId, rawCustomerName, reconcileStatus, paymentMode, chequeNo, totalAmount, allocations, newSlaRate } = body;
      const trimmedRawName =
        rawCustomerName !== undefined ? String(rawCustomerName).trim() : undefined;
      const existing = await prisma.incomeReceipt.findUnique({
        where: { id },
        include: { allocations: true },
      });

      const updatedAmount = totalAmount !== undefined ? roundPKR(Number(totalAmount)) : undefined;

      if (newSlaRate !== undefined && (customerId || existing?.customerId)) {
        await prisma.customer.update({
          where: { id: Number(customerId || existing?.customerId) },
          data: {
            defaultSlaRate: roundPKR(Number(newSlaRate)),
            slaEffectiveFrom: fiscalMonth || null,
            isActiveSla: true,
          },
        });
      }

      await prisma.incomeReceipt.update({
        where: { id },
        data: {
          ...(customerId !== undefined ? { customerId: customerId || null } : {}),
          ...(trimmedRawName ? { rawCustomerName: trimmedRawName } : {}),
          ...(reconcileStatus ? { reconcileStatus, anomalyReason: reconcileStatus === "MATCHED" ? null : undefined } : {}),
          ...(paymentMode ? { paymentMode } : {}),
          ...(chequeNo !== undefined ? { chequeNo } : {}),
          ...(updatedAmount !== undefined ? { totalAmount: updatedAmount } : {}),
        },
      });

      // Auto-learn CustomerAlias when user maps an unrecognized handwritten spelling
      if (customerId && existing?.rawCustomerName) {
        const cust = await prisma.customer.findUnique({ where: { id: Number(customerId) } });
        if (cust && cust.name.toLowerCase() !== existing.rawCustomerName.trim().toLowerCase()) {
          await prisma.customerAlias.upsert({
            where: { aliasName: existing.rawCustomerName.trim() },
            update: { customerId: cust.id },
            create: { customerId: cust.id, aliasName: existing.rawCustomerName.trim() },
          });
        }
      }

      if (Array.isArray(allocations) && allocations.length > 0) {
        await prisma.incomeAllocation.deleteMany({ where: { receiptId: id } });
        await prisma.incomeAllocation.createMany({
          data: allocations.map((a: { category: string; amount: number; coverageMonth: string; sdProjectId?: number | null }) => ({
            receiptId: id,
            category: a.category,
            amount: roundPKR(Number(a.amount)),
            coverageMonth: a.coverageMonth,
            sdProjectId: a.sdProjectId || null,
          })),
        });
      } else if (updatedAmount !== undefined && existing && existing.allocations.length === 1) {
        // Keep single allocation in sync when user edits the receipt amount inline
        await prisma.incomeAllocation.update({
          where: { id: existing.allocations[0].id },
          data: { amount: updatedAmount },
        });
      }

      if (fiscalMonth && !reconcileStatus) {
        await runReconciliation(fiscalMonth);
      }
      return NextResponse.json({ ok: true });
    }

    if (action === "UPDATE_EXPENSE") {
      const { id, description, category, amount, expenseDate, reconcileStatus } = body;
      const trimmedDesc =
        description !== undefined ? String(description).trim() : undefined;
      const parsedDate =
        expenseDate !== undefined && String(expenseDate).trim()
          ? new Date(`${String(expenseDate).slice(0, 10)}T12:00:00Z`)
          : undefined;
      await prisma.expenseEntry.update({
        where: { id },
        data: {
          ...(trimmedDesc ? { description: trimmedDesc } : {}),
          ...(category !== undefined ? { category } : {}),
          ...(amount !== undefined ? { amount: roundPKR(Number(amount)) } : {}),
          ...(parsedDate && !Number.isNaN(parsedDate.getTime()) ? { expenseDate: parsedDate } : {}),
          ...(reconcileStatus ? { reconcileStatus, anomalyReason: reconcileStatus === "MATCHED" ? null : undefined } : {}),
        },
      });
      return NextResponse.json({ ok: true });
    }

    if (action === "DELETE_ITEM") {
      const { itemType, id } = body;
      if (itemType === "INCOME") await prisma.incomeReceipt.delete({ where: { id } });
      else if (itemType === "EXPENSE") await prisma.expenseEntry.delete({ where: { id } });
      else if (itemType === "BANK") await prisma.bankTransaction.delete({ where: { id } });
      else if (itemType === "DRAWING") {
        await prisma.asimPayout.updateMany({
          where: { linkedDrawingId: Number(id) },
          data: { linkedDrawingId: null },
        });
        await prisma.partnerDrawing.delete({ where: { id: Number(id) } });
      }
      return NextResponse.json({ ok: true });
    }

    if (action === "APPROVE_EXPENSE") {
      await prisma.expenseEntry.update({
        where: { id: body.id },
        data: { reconcileStatus: "MATCHED", anomalyReason: null },
      });
      return NextResponse.json({ ok: true });
    }

    if ((action === "COPY_SALARIES" || action === "POPULATE_FIXED_EXPENSES") && fiscalMonth) {
      const fixedItems = await prisma.fixedMonthlyExpense.findMany({
        where: { isActive: true, amount: { gt: 0 } },
        orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
      });
      const d = new Date(`${fiscalMonth}-01T12:00:00Z`);
      let created = 0;
      for (const f of fixedItems) {
        const exists = await prisma.expenseEntry.findFirst({
          where: { fiscalMonth, description: f.name },
        });
        if (!exists) {
          await prisma.expenseEntry.create({
            data: {
              expenseDate: d,
              fiscalMonth,
              category: f.category,
              description: f.name,
              amount: f.amount,
              paymentMode: f.paymentMode,
              isPostedOnSheet: true,
              reconcileStatus: "MATCHED",
            },
          });
          created++;
        }
      }
      return NextResponse.json({ ok: true, created });
    }

    if (action === "ADD_MANUAL_INCOME" && fiscalMonth) {
      const { receiptDate, customerId, rawCustomerName, category, paymentMode, chequeNo, amount, notes } = body;
      const amt = roundPKR(Number(amount || 0));
      if (amt <= 0) return NextResponse.json({ error: "Amount must be greater than 0" }, { status: 400 });

      let resolvedCustomerId: number | null = customerId ? Number(customerId) : null;
      let custName = String(rawCustomerName || "").trim();
      if (resolvedCustomerId) {
        const c = await prisma.customer.findUnique({ where: { id: resolvedCustomerId } });
        if (c) custName = c.name;
      } else if (custName && custName.toLowerCase() !== "manual entry") {
        const existingCust = await prisma.customer.findFirst({
          where: { name: { equals: custName, mode: "insensitive" } },
        });
        if (existingCust) {
          resolvedCustomerId = existingCust.id;
          custName = existingCust.name;
        } else {
          const existingAlias = await prisma.customerAlias.findFirst({
            where: { aliasName: { equals: custName, mode: "insensitive" } },
            include: { customer: true },
          });
          if (existingAlias) {
            resolvedCustomerId = existingAlias.customer.id;
            custName = existingAlias.customer.name;
          } else {
            const isSla = (category || "SLA") === "SLA";
            const createdCust = await prisma.customer.create({
              data: {
                name: custName,
                defaultSlaRate: isSla ? amt : 0,
                isActiveSla: isSla,
              },
            });
            resolvedCustomerId = createdCust.id;
            custName = createdCust.name;
          }
        }
      }
      if (!custName) custName = "Manual Entry";

      const iso = receiptDate && /^\d{4}-\d{2}-\d{2}/.test(receiptDate)
        ? receiptDate.slice(0, 10)
        : `${fiscalMonth}-15`;

      await prisma.incomeReceipt.create({
        data: {
          receiptDate: new Date(`${iso}T12:00:00Z`),
          fiscalMonth,
          customerId: resolvedCustomerId,
          rawCustomerName: custName,
          paymentMode: paymentMode || "CASH",
          chequeNo: chequeNo ? String(chequeNo).trim() : null,
          totalAmount: amt,
          isPostedOnSheet: false,
          reconcileStatus: "MATCHED",
          notes: notes ? String(notes).trim() : "Manual Entry",
          allocations: {
            create: {
              category: category || "SLA",
              amount: amt,
              coverageMonth: fiscalMonth,
            },
          },
        },
      });
      return NextResponse.json({ ok: true });
    }

    if (action === "ADD_MANUAL_EXPENSE" && fiscalMonth) {
      const { expenseDate, category, description, amount, paymentMode } = body;
      const amt = roundPKR(Number(amount || 0));
      const desc = String(description || "").trim();
      if (!desc || amt <= 0) {
        return NextResponse.json({ error: "Description and positive amount are required" }, { status: 400 });
      }
      const iso = expenseDate && /^\d{4}-\d{2}-\d{2}/.test(expenseDate)
        ? expenseDate.slice(0, 10)
        : `${fiscalMonth}-15`;

      await prisma.expenseEntry.create({
        data: {
          expenseDate: new Date(`${iso}T12:00:00Z`),
          fiscalMonth,
          category: category || "OFFICE",
          description: desc,
          amount: amt,
          paymentMode: paymentMode || "CASH",
          isPostedOnSheet: false,
          reconcileStatus: "MATCHED",
        },
      });
      return NextResponse.json({ ok: true });
    }

    if (action === "ADD_DRAWING") {
      const { memberId, amount, paymentMode, notes, entryDate } = body;
      await prisma.partnerDrawing.create({
        data: {
          entryDate: entryDate ? new Date(entryDate) : new Date(),
          fiscalMonth,
          memberId: Number(memberId),
          amount: roundPKR(Number(amount)),
          paymentMode: paymentMode || "CASH",
          notes: notes || null,
        },
      });
      return NextResponse.json({ ok: true });
    }

    if (action === "LOCK_MONTH" && fiscalMonth) {
      const summary = await getMonthlyFinancialSummary(fiscalMonth);
      await prisma.monthlyClosing.upsert({
        where: { fiscalMonth },
        update: { isLocked: true },
        create: {
          fiscalYear: getFiscalYear(fiscalMonth),
          fiscalMonth,
          bankOpening: summary.bankOpening,
          cashOpening: summary.cashOpening,
          donationOpening: summary.donationOpening,
          isLocked: true,
        },
      });

      // Automatically carry closing balances forward into next month's opening
      const nextMonth = getNextMonth(fiscalMonth);
      await prisma.monthlyClosing.upsert({
        where: { fiscalMonth: nextMonth },
        update: {
          bankOpening: summary.bankClosing,
          cashOpening: summary.cashClosing,
          donationOpening: summary.donationPayable,
        },
        create: {
          fiscalYear: getFiscalYear(nextMonth),
          fiscalMonth: nextMonth,
          bankOpening: summary.bankClosing,
          cashOpening: summary.cashClosing,
          donationOpening: summary.donationPayable,
        },
      });

      return NextResponse.json({ ok: true, nextMonth });
    }

    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Update failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
