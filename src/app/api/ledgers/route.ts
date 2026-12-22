import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { chequeNumbersMatch, getFiscalYearMonths, roundPKR, toNumber } from "@/lib/money";

export interface BankCategoryPart {
  category: string; // SLA | SOFTWARE | VISIT | MACHINE | MR | OTHER | BTC | RENT | DONATION | FEE | RETURN | UNCLASSIFIED
  amount: number;
  inferred?: boolean;
}

function normalizeCategory(raw: string): string {
  const u = raw.toUpperCase();
  if (u === "SLA" || u === "MR") return "SLA";
  if (u === "SOFTWARE") return "SOFTWARE";
  if (u === "VISIT") return "VISIT";
  if (u === "MACHINE") return "MACHINE";
  return "OTHER";
}

function inferCategoryFromNote(note?: string | null): string | null {
  if (!note) return null;
  const n = note.toLowerCase();
  if (/(software|impulse|cloud|pos|erp|web|app|sd\b|license|licence|development)/i.test(n)) {
    return "SOFTWARE";
  }
  if (/\b(sla|contract|monthly|maintenance|retainer)\b/i.test(n)) {
    return "SLA";
  }
  if (/\bvisit/i.test(n)) return "VISIT";
  if (/\bmachine/i.test(n)) return "MACHINE";
  return null;
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const scope = searchParams.get("scope"); // MONTH | FY | ALL
  const month = searchParams.get("month");
  const fy = searchParams.get("fy");

  let bankWhere: { fiscalMonth?: string | { in: string[] } } | undefined = undefined;
  let receiptWhere: { fiscalMonth?: string | { in: string[] } } | undefined = undefined;

  if (scope === "MONTH" && month && month !== "ALL") {
    bankWhere = { fiscalMonth: month };
    receiptWhere = { fiscalMonth: month };
  } else if (scope === "FY" && fy) {
    const fyMonths = getFiscalYearMonths(fy);
    bankWhere = { fiscalMonth: { in: fyMonths } };
    receiptWhere = { fiscalMonth: { in: fyMonths } };
  } else if (!scope && month && month !== "ALL") {
    bankWhere = { fiscalMonth: month };
    receiptWhere = { fiscalMonth: month };
  }

  const [bankTxsRaw, monthReceipts, sdProjects, customers, pendingSoftware, totalBankCount] =
    await Promise.all([
      prisma.bankTransaction.findMany({
        where: bankWhere,
        include: {
          customer: true,
          incomeReceipts: {
            include: { allocations: true },
          },
        },
        orderBy: [{ postDate: "desc" }, { id: "desc" }],
      }),
      prisma.incomeReceipt.findMany({
        where: receiptWhere,
        include: { allocations: true },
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
      prisma.bankTransaction.count(),
    ]);

  // Index receipts by (fiscalMonth, customerId) for fallback classification of historical unlinked bank rows
  const receiptsByMonthCust = new Map<string, typeof monthReceipts>();
  for (const r of monthReceipts) {
    if (!r.customerId) continue;
    const key = `${r.fiscalMonth}|${r.customerId}`;
    const arr = receiptsByMonthCust.get(key) || [];
    arr.push(r);
    receiptsByMonthCust.set(key, arr);
  }

  const bankTxs = bankTxsRaw.map((b) => {
    const credit = roundPKR(toNumber(b.credit));
    const debit = roundPKR(toNumber(b.debit));
    const bankBalance = roundPKR(toNumber(b.bankBalance));

    let categories: BankCategoryPart[] = [];
    const linkedReceiptIds = b.incomeReceipts.map((r) => r.id);

    // 1. Non-revenue bank types (Debits / Returns / BTC / Rent / Donation / Fee)
    if (["BTC", "RENT", "DONATION", "FEE", "RETURN"].includes(b.txType)) {
      categories = [{ category: b.txType, amount: debit > 0 ? debit : credit }];
    } else if (b.incomeReceipts.length > 0) {
      // 2. Authoritative direct link to IncomeReceipt allocations
      const catTotals = new Map<string, number>();
      for (const r of b.incomeReceipts) {
        for (const a of r.allocations) {
          const c = normalizeCategory(a.category);
          catTotals.set(c, roundPKR((catTotals.get(c) || 0) + toNumber(a.amount)));
        }
      }
      categories = Array.from(catTotals.entries()).map(([category, amount]) => ({
        category,
        amount,
      }));
    } else if (credit > 0) {
      // 3. Fallback: match same-month + same-customer receipt (exact amount or cheque # match) for historical imports
      if (b.customerId) {
        const candidates = receiptsByMonthCust.get(`${b.fiscalMonth}|${b.customerId}`) || [];
        let matched =
          candidates.find(
            (r) =>
              b.chequeNo &&
              r.chequeNo &&
              chequeNumbersMatch(r.chequeNo, b.chequeNo) &&
              Math.abs(toNumber(r.totalAmount) - credit) < 1
          ) ||
          candidates.find((r) => Math.abs(toNumber(r.totalAmount) - credit) < 1);

        // Also catch multi-cheque combined receipts (e.g. Tecno 40456 x 3 = 121368) or 1 single receipt in that month
        if (!matched && candidates.length === 1) {
          const single = candidates[0];
          const singleAmt = toNumber(single.totalAmount);
          if (singleAmt > credit && single.allocations.length > 0) {
            const uniqueCats = Array.from(new Set(single.allocations.map((a) => normalizeCategory(a.category))));
            if (uniqueCats.length === 1) {
              matched = single;
            }
          }
        }

        if (matched && matched.allocations.length > 0) {
          const catTotals = new Map<string, number>();
          for (const a of matched.allocations) {
            const c = normalizeCategory(a.category);
            catTotals.set(c, roundPKR((catTotals.get(c) || 0) + toNumber(a.amount)));
          }
          // Scale to bank credit if matched against a combined multi-cheque receipt
          const entries = Array.from(catTotals.entries());
          if (entries.length === 1) {
            categories = [{ category: entries[0][0], amount: credit, inferred: true }];
          } else {
            categories = entries.map(([category, amount]) => ({
              category,
              amount,
              inferred: true,
            }));
          }
        }
      }

      // 4. Fallback: explicit note keyword (e.g., "Software", "Contract", "SLA")
      if (categories.length === 0) {
        const noteCat = inferCategoryFromNote(b.note);
        if (noteCat) {
          categories = [{ category: noteCat, amount: credit, inferred: true }];
        }
      }

      // 5. Fallback: customer's active SLA rate matches credit exactly
      if (
        categories.length === 0 &&
        b.customer &&
        b.customer.isActiveSla &&
        toNumber(b.customer.defaultSlaRate) > 0 &&
        Math.abs(toNumber(b.customer.defaultSlaRate) - credit) < 1
      ) {
        categories = [{ category: "SLA", amount: credit, inferred: true }];
      }

      if (categories.length === 0) {
        categories = [{ category: "UNCLASSIFIED", amount: credit }];
      }
    } else if (debit > 0) {
      categories = [{ category: b.txType || "DEBIT", amount: debit }];
    }

    return {
      id: b.id,
      postDate: b.postDate.toISOString(),
      description: b.description,
      chequeNo: b.chequeNo,
      debit,
      credit,
      bankBalance,
      txType: b.txType,
      fiscalMonth: b.fiscalMonth,
      customerId: b.customerId,
      customer: b.customer ? { id: b.customer.id, name: b.customer.name } : null,
      note: b.note,
      reconcileStatus: b.reconcileStatus,
      isLinked: linkedReceiptIds.length > 0,
      categories,
    };
  });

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
    totalBankCount,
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
