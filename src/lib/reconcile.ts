import { prisma } from "./prisma";
import { chequeNumbersMatch, normalizeName, roundPKR, toNumber } from "./money";

export async function resolveCustomerByName(rawName: string): Promise<{
  customerId: number | null;
  matchedName: string | null;
  defaultSlaRate: number;
}> {
  const norm = normalizeName(rawName);
  if (!norm) return { customerId: null, matchedName: null, defaultSlaRate: 0 };

  const [customers, aliases] = await Promise.all([
    prisma.customer.findMany(),
    prisma.customerAlias.findMany({ include: { customer: true } }),
  ]);

  // 1. Exact normalized match on Customer name
  for (const c of customers) {
    if (normalizeName(c.name) === norm) {
      return { customerId: c.id, matchedName: c.name, defaultSlaRate: toNumber(c.defaultSlaRate) };
    }
  }
  // 2. Exact normalized match on Alias
  for (const a of aliases) {
    if (normalizeName(a.aliasName) === norm) {
      return {
        customerId: a.customer.id,
        matchedName: a.customer.name,
        defaultSlaRate: toNumber(a.customer.defaultSlaRate),
      };
    }
  }
  // 3. Substring containment match (e.g. "Dr Frigz" vs "Dr. Frigz", "Hint Fashion")
  for (const c of customers) {
    const cn = normalizeName(c.name);
    if (cn.length >= 3 && (norm.includes(cn) || cn.includes(norm))) {
      return { customerId: c.id, matchedName: c.name, defaultSlaRate: toNumber(c.defaultSlaRate) };
    }
  }

  return { customerId: null, matchedName: null, defaultSlaRate: 0 };
}

export async function resolveTeamMember(rawName?: string | null): Promise<number | null> {
  if (!rawName) return null;
  const norm = normalizeName(rawName);
  if (!norm || norm === "bank" || norm === "online") return null;
  const members = await prisma.teamMember.findMany();
  for (const m of members) {
    const mn = normalizeName(m.name);
    if (mn === norm || norm.includes(mn) || mn.includes(norm)) {
      return m.id;
    }
  }
  return null;
}

/**
 * 3-Way Reconciliation Engine:
 * Cross-checks Paper Income Sheets ↔ Bank Statement ↔ Customer SLA Rates & Recurring Expenses.
 */
export async function runReconciliation(fiscalMonth: string) {
  const [bankTxs, receipts, expenses, customers] = await Promise.all([
    prisma.bankTransaction.findMany({
      where: { fiscalMonth },
      include: { customer: true },
      orderBy: { postDate: "asc" },
    }),
    prisma.incomeReceipt.findMany({
      where: { fiscalMonth },
      include: { customer: true, allocations: true },
      orderBy: { receiptDate: "asc" },
    }),
    prisma.expenseEntry.findMany({
      where: { fiscalMonth },
      orderBy: { expenseDate: "asc" },
    }),
    prisma.customer.findMany(),
  ]);

  const linkedBankIds = new Set<number>();
  for (const r of receipts) {
    if (r.linkedBankTxId) linkedBankIds.add(r.linkedBankTxId);
  }

  // Helper to locate an unlinked bank transaction for a CHEQUE or ONLINE receipt
  const findMatchingBankTx = (receipt: (typeof receipts)[number], amt: number) => {
    const rTime = receipt.receiptDate.getTime();
    const dayMs = 86400000;
    let chequeMismatchFlag: string | null = null;

    // Priority 1: Suffix cheque number + exact amount match
    if (receipt.chequeNo) {
      const chqMatch = bankTxs.find(
        (b) =>
          !linkedBankIds.has(b.id) &&
          b.txType !== "RETURN" &&
          toNumber(b.credit) === amt &&
          chequeNumbersMatch(receipt.chequeNo, b.chequeNo)
      );
      if (chqMatch) return { bankMatch: chqMatch, chequeMismatchFlag };
    }

    // Priority 2: Exact amount + date proximity (±7 days) + compatible txType
    const amountMatches = bankTxs.filter((b) => {
      if (linkedBankIds.has(b.id)) return false;
      if (b.txType === "RETURN") return false;
      if (toNumber(b.credit) !== amt) return false;
      if (b.customerId && receipt.customerId && b.customerId !== receipt.customerId) return false;
      const daysDiff = Math.abs(b.postDate.getTime() - rTime) / dayMs;
      if (daysDiff > 7) return false;
      if (receipt.paymentMode === "CHEQUE" && !b.chequeNo && (b.txType === "IBFT" || b.txType === "RAAST")) {
        return false;
      }
      return true;
    });
    if (amountMatches.length >= 1) {
      amountMatches.sort(
        (a, b) => Math.abs(a.postDate.getTime() - rTime) - Math.abs(b.postDate.getTime() - rTime)
      );
      const best = amountMatches[0];
      if (receipt.chequeNo && best.chequeNo && !chequeNumbersMatch(receipt.chequeNo, best.chequeNo)) {
        chequeMismatchFlag = `Cheque # mismatch: sheet says "${receipt.chequeNo}" but bank shows "${best.chequeNo}"`;
      }
      return { bankMatch: best, chequeMismatchFlag };
    }

    // Priority 3: Same Talli fiscalMonth + same customer + exact amount (handles early-next-month clearances & Excel imports > 7 days apart)
    if (receipt.customerId) {
      const sameMonthMatches = bankTxs.filter((b) => {
        if (linkedBankIds.has(b.id)) return false;
        if (b.txType === "RETURN") return false;
        if (toNumber(b.credit) !== amt) return false;
        if (b.customerId !== receipt.customerId) return false;
        if (receipt.paymentMode === "CHEQUE" && !b.chequeNo && (b.txType === "IBFT" || b.txType === "RAAST")) {
          return false;
        }
        return true;
      });
      if (sameMonthMatches.length >= 1) {
        sameMonthMatches.sort(
          (a, b) => Math.abs(a.postDate.getTime() - rTime) - Math.abs(b.postDate.getTime() - rTime)
        );
        return { bankMatch: sameMonthMatches[0], chequeMismatchFlag };
      }
    }

    return { bankMatch: undefined, chequeMismatchFlag };
  };

  // Step 1: Match Paper CHEQUE & ONLINE receipts against Bank Transactions
  for (const receipt of receipts) {
    const amt = roundPKR(toNumber(receipt.totalAmount));

    // Respect manual user approvals, but still attach an unlinked bank transaction if one now exists in this Talli month
    if (receipt.reconcileStatus === "MATCHED" && !receipt.anomalyReason) {
      if (
        (receipt.paymentMode === "CHEQUE" || receipt.paymentMode === "ONLINE") &&
        !receipt.linkedBankTxId
      ) {
        const { bankMatch } = findMatchingBankTx(receipt, amt);
        if (bankMatch) {
          linkedBankIds.add(bankMatch.id);
          await prisma.incomeReceipt.update({
            where: { id: receipt.id },
            data: { linkedBankTxId: bankMatch.id },
          });
          await prisma.bankTransaction.update({
            where: { id: bankMatch.id },
            data: {
              customerId: bankMatch.customerId ?? receipt.customerId,
              reconcileStatus: "MATCHED",
              anomalyReason: null,
            },
          });
        }
      }
      continue;
    }

    const flags: string[] = [];
    let status: "MATCHED" | "NEEDS_REVIEW" | "ANOMALY" = "MATCHED";
    let matchedBankId = receipt.linkedBankTxId;

    if (!receipt.customerId) {
      flags.push(`Unrecognized customer "${receipt.rawCustomerName}"`);
      status = "NEEDS_REVIEW";
    }

    if (receipt.confidence < 0.78) {
      flags.push(`Low handwriting confidence (${Math.round(receipt.confidence * 100)}%) — verify image`);
      status = "NEEDS_REVIEW";
    }

    // Bank matching for CHEQUE and ONLINE receipts
    if (receipt.paymentMode === "CHEQUE" || receipt.paymentMode === "ONLINE") {
      let bankMatch = matchedBankId
        ? bankTxs.find((b) => b.id === matchedBankId)
        : undefined;

      if (!bankMatch) {
        const found = findMatchingBankTx(receipt, amt);
        bankMatch = found.bankMatch;
        if (found.chequeMismatchFlag) {
          flags.push(found.chequeMismatchFlag);
          status = "ANOMALY";
        }
      }

      if (bankMatch) {
        matchedBankId = bankMatch.id;
        linkedBankIds.add(bankMatch.id);
        await prisma.bankTransaction.update({
          where: { id: bankMatch.id },
          data: {
            customerId: bankMatch.customerId ?? receipt.customerId,
            reconcileStatus: status === "ANOMALY" ? "ANOMALY" : "MATCHED",
            anomalyReason: status === "ANOMALY" ? flags.join(" • ") : null,
          },
        });
      } else {
        flags.push(
          receipt.paymentMode === "CHEQUE"
            ? `Cheque (${receipt.chequeNo || "no #"}) not yet cleared in Bank Statement`
            : `Online transfer of ${amt.toLocaleString("en-PK")} not matched in Bank Statement`
        );
        status = "ANOMALY";
      }
    }

    // Step 2: Check against Customer's Expected SLA Contract Rate
    if (receipt.customer && toNumber(receipt.customer.defaultSlaRate) > 0) {
      const slaRate = roundPKR(toNumber(receipt.customer.defaultSlaRate));
      const isPureSla =
        receipt.allocations.length === 1 && receipt.allocations[0].category === "SLA";
      if (isPureSla && Math.abs(amt - slaRate) > 1) {
        const ratio = amt / slaRate;
        if (Math.abs(ratio - Math.round(ratio)) < 0.01 && Math.round(ratio) >= 2) {
          flags.push(
            `Paid ${Math.round(ratio)}× SLA rate (${slaRate.toLocaleString("en-PK")}) — confirm ${Math.round(ratio)}-month spread`
          );
          if (status === "MATCHED") status = "NEEDS_REVIEW";
        } else if (amt > slaRate) {
          flags.push(
            `Exceeds SLA rate (${slaRate.toLocaleString("en-PK")}) by ${(amt - slaRate).toLocaleString("en-PK")} — split into SLA + Software/Visit?`
          );
          status = "ANOMALY";
        } else {
          flags.push(
            `Underpayment vs SLA rate (${slaRate.toLocaleString("en-PK")}) — short by ${(slaRate - amt).toLocaleString("en-PK")}`
          );
          status = "ANOMALY";
        }
      }
    }

    await prisma.incomeReceipt.update({
      where: { id: receipt.id },
      data: {
        linkedBankTxId: matchedBankId,
        reconcileStatus: status,
        anomalyReason: flags.length > 0 ? flags.join(" • ") : null,
      },
    });
  }

  // Step 3: Smart Auto-Identification & Flagging for Unmatched Bank Transactions
  // Built-in recurring direct-to-bank patterns + self-learning from previously verified bank history
  const RECURRING_BANK_RULES: Array<{
    customerName: string;
    txTypes: string[];
    amounts: number[];
    dayMin?: number;
    dayMax?: number;
  }> = [
    { customerName: "AKI", txTypes: ["IBFT", "RAAST"], amounts: [20000, 25000], dayMin: 1, dayMax: 5 },
    { customerName: "Sesil", txTypes: ["IBFT", "RAAST"], amounts: [40000, 50000], dayMin: 5, dayMax: 10 },
    { customerName: "SIAL", txTypes: ["IBFT", "DEPOSIT"], amounts: [175998, 193598] },
    { customerName: "Mid East", txTypes: ["DEPOSIT", "IBFT"], amounts: [22000] },
    { customerName: "Blue Ice", txTypes: ["DEPOSIT", "IBFT"], amounts: [45000] },
    { customerName: "Vitra", txTypes: ["DEPOSIT", "IBFT"], amounts: [25000] },
    { customerName: "Tecno", txTypes: ["DEPOSIT"], amounts: [40456, 35179] },
    { customerName: "Towne", txTypes: ["DEPOSIT", "IBFT"], amounts: [24200] },
  ];

  // Also load previously verified bank transactions to self-learn new recurring patterns
  const historicalVerifiedBank = await prisma.bankTransaction.findMany({
    where: {
      customerId: { not: null },
      reconcileStatus: "MATCHED",
      credit: { gt: 0 },
      fiscalMonth: { not: fiscalMonth },
    },
    select: { customerId: true, txType: true, credit: true, postDate: true },
  });

  for (const b of bankTxs) {
    if (linkedBankIds.has(b.id)) continue;
    if (b.txType === "BTC" || b.txType === "RENT" || b.txType === "DONATION" || b.txType === "FEE") {
      await prisma.bankTransaction.update({
        where: { id: b.id },
        data: { reconcileStatus: "MATCHED", anomalyReason: null },
      });
      continue;
    }
    if (b.txType === "RETURN") {
      await prisma.bankTransaction.update({
        where: { id: b.id },
        data: {
          reconcileStatus: "ANOMALY",
          anomalyReason: "Returned / Bounced Cheque — verify reversal pair",
        },
      });
      continue;
    }

    const credit = roundPKR(toNumber(b.credit));
    if (credit > 0 && !b.customerId) {
      const dayOfMonth = b.postDate.getUTCDate();
      let autoCustomerId: number | null = null;
      let autoReason: string | null = null;

      // 1. Check recurring direct-to-bank signatures (e.g. AKI 20k IBFT on 1st-5th, Sesil 50k on 5th-10th)
      for (const rule of RECURRING_BANK_RULES) {
        if (!rule.txTypes.includes(b.txType)) continue;
        if (!rule.amounts.some((a) => Math.abs(a - credit) < 1)) continue;
        if (rule.dayMin !== undefined && dayOfMonth < rule.dayMin) continue;
        if (rule.dayMax !== undefined && dayOfMonth > rule.dayMax) continue;
        const cust = customers.find((c) => normalizeName(c.name) === normalizeName(rule.customerName));
        if (cust) {
          autoCustomerId = cust.id;
          autoReason = `Auto-identified as ${cust.name} (recurring ${credit.toLocaleString("en-PK")} ${b.txType}) — click Verify to confirm`;
          break;
        }
      }

      // 2. Self-learning from previously verified bank history (same txType + exact amount + ±5 day window)
      if (!autoCustomerId) {
        const histMatches = historicalVerifiedBank.filter(
          (h) =>
            h.txType === b.txType &&
            Math.abs(toNumber(h.credit) - credit) < 1 &&
            Math.abs(h.postDate.getUTCDate() - dayOfMonth) <= 5
        );
        const uniqueCustIds = Array.from(new Set(histMatches.map((h) => h.customerId).filter(Boolean)));
        if (uniqueCustIds.length === 1 && uniqueCustIds[0]) {
          const cust = customers.find((c) => c.id === uniqueCustIds[0]);
          if (cust) {
            autoCustomerId = cust.id;
            autoReason = `Learned from bank history: ${cust.name} (${credit.toLocaleString("en-PK")} ${b.txType}) — click Verify`;
          }
        }
      }

      // 3. Unique exact SLA rate match (e.g. only 1 customer in company has that exact SLA amount)
      if (!autoCustomerId) {
        const exactSlaMatches = customers.filter((c) => Math.abs(toNumber(c.defaultSlaRate) - credit) < 1);
        if (exactSlaMatches.length === 1) {
          autoCustomerId = exactSlaMatches[0].id;
          autoReason = `Auto-matched by unique SLA rate: ${exactSlaMatches[0].name} — click Verify`;
        }
      }

      if (autoCustomerId) {
        await prisma.bankTransaction.update({
          where: { id: b.id },
          data: {
            customerId: autoCustomerId,
            reconcileStatus: "NEEDS_REVIEW",
            anomalyReason: autoReason,
          },
        });
      } else {
        const suggestions = customers
          .filter((c) => Math.abs(toNumber(c.defaultSlaRate) - credit) < 1)
          .map((c) => c.name);
        const hint =
          suggestions.length > 0
            ? `Unknown Bank Deposit — likely: ${suggestions.slice(0, 3).join(", ")}`
            : `Unknown Bank Deposit (${credit.toLocaleString("en-PK")}) — not on office paper sheets`;

        await prisma.bankTransaction.update({
          where: { id: b.id },
          data: {
            reconcileStatus: "ANOMALY",
            anomalyReason: hint,
          },
        });
      }
    }
  }

  // Step 4: Flag Low-Confidence Expenses
  for (const e of expenses) {
    if (e.confidence < 0.78) {
      await prisma.expenseEntry.update({
        where: { id: e.id },
        data: {
          reconcileStatus: "NEEDS_REVIEW",
          anomalyReason: `Low handwriting confidence (${Math.round(e.confidence * 100)}%) — verify amount`,
        },
      });
    }
  }
}

export async function getMonthlyFinancialSummary(fiscalMonth: string) {
  const [closing, bankTxs, receipts, expenses, drawings, activeSlaCustomers] =
    await Promise.all([
      prisma.monthlyClosing.findUnique({ where: { fiscalMonth } }),
      prisma.bankTransaction.findMany({ where: { fiscalMonth } }),
      prisma.incomeReceipt.findMany({
        where: { fiscalMonth },
        include: { allocations: true, customer: true, givenTo: true, collectedBy: true },
      }),
      prisma.expenseEntry.findMany({ where: { fiscalMonth } }),
      prisma.partnerDrawing.findMany({
        where: { fiscalMonth },
        include: { member: true },
      }),
      prisma.customer.findMany({
        where: { isActiveSla: true, defaultSlaRate: { gt: 0 } },
        orderBy: { name: "asc" },
      }),
    ]);

  const bankOpening = roundPKR(toNumber(closing?.bankOpening));
  const cashOpening = roundPKR(toNumber(closing?.cashOpening));
  const donationOpening = roundPKR(toNumber(closing?.donationOpening));

  // Bank totals
  const bankCredits = roundPKR(
    bankTxs.reduce((s, t) => s + (t.txType === "RETURN" ? 0 : toNumber(t.credit)), 0)
  );
  const bankDebits = roundPKR(
    bankTxs.reduce((s, t) => s + (t.txType === "RETURN" ? 0 : toNumber(t.debit)), 0)
  );
  const btcInflowToCash = roundPKR(
    bankTxs.filter((t) => t.txType === "BTC").reduce((s, t) => s + toNumber(t.debit), 0)
  );
  const bankClosing = roundPKR(bankOpening + bankCredits - bankDebits);

  // Cash income (from paper cash receipts + BTC inflow from bank)
  const cashReceipts = roundPKR(
    receipts
      .filter((r) => r.paymentMode === "CASH")
      .reduce((s, r) => s + toNumber(r.totalAmount), 0)
  );
  const cashExpenses = roundPKR(
    expenses
      .filter((e) => e.paymentMode === "CASH")
      .reduce((s, e) => s + toNumber(e.amount), 0)
  );
  const cashDrawings = roundPKR(
    drawings
      .filter((d) => d.paymentMode === "CASH")
      .reduce((s, d) => s + toNumber(d.amount), 0)
  );
  const cashClosing = roundPKR(
    cashOpening + cashReceipts + btcInflowToCash - cashExpenses - cashDrawings
  );

  // Revenue breakdown by allocation category
  let totalContract = 0;
  let totalSoftware = 0;
  let totalOther = 0;
  const paidCustomerIds = new Set<number>();

  for (const r of receipts) {
    if (r.customerId) paidCustomerIds.add(r.customerId);
    for (const a of r.allocations) {
      const amt = toNumber(a.amount);
      if (a.category === "SLA" || a.category === "MR") totalContract += amt;
      else if (a.category === "SOFTWARE") totalSoftware += amt;
      else totalOther += amt;
    }
  }
  for (const b of bankTxs) {
    if (b.customerId) paidCustomerIds.add(b.customerId);
  }

  // Exact 10% Donation rule on Software Income
  const donationAccrued = roundPKR(totalSoftware * 0.1);
  const donationPaid = roundPKR(
    expenses
      .filter((e) => e.category === "DONATION_PAID")
      .reduce((s, e) => s + toNumber(e.amount), 0) +
      bankTxs
        .filter((t) => t.txType === "DONATION")
        .reduce((s, t) => s + toNumber(t.debit), 0)
  );
  const donationPayable = roundPKR(donationOpening + donationAccrued - donationPaid);

  // Cash Custody breakdown (Given To Arfan / Usman / Collectors)
  const custodyMap = new Map<string, number>();
  for (const r of receipts) {
    if (r.paymentMode !== "CASH") continue;
    const holder =
      r.givenTo?.name || r.rawGivenTo || r.collectedBy?.name || r.rawCollectedBy || "Unassigned";
    custodyMap.set(holder, roundPKR((custodyMap.get(holder) || 0) + toNumber(r.totalAmount)));
  }

  // Missing monthly SLA payers (automatically excludes customers prepaid through this month!)
  const missingSlaCustomers = activeSlaCustomers
    .filter((c) => {
      if (paidCustomerIds.has(c.id)) return false;
      if (c.paidThroughMonth && c.paidThroughMonth >= fiscalMonth) return false;
      return true;
    })
    .map((c) => ({
      id: c.id,
      name: c.name,
      expectedRate: toNumber(c.defaultSlaRate),
    }));

  // Anomaly counts
  const anomaliesCount =
    bankTxs.filter((b) => b.reconcileStatus === "ANOMALY").length +
    receipts.filter((r) => r.reconcileStatus === "ANOMALY").length +
    expenses.filter((e) => e.reconcileStatus === "ANOMALY").length;

  const reviewCount =
    bankTxs.filter((b) => b.reconcileStatus === "NEEDS_REVIEW").length +
    receipts.filter((r) => r.reconcileStatus === "NEEDS_REVIEW").length +
    expenses.filter((e) => e.reconcileStatus === "NEEDS_REVIEW").length;

  return {
    fiscalMonth,
    isLocked: closing?.isLocked ?? false,
    bankOpening,
    cashOpening,
    totalForward: roundPKR(bankOpening + cashOpening),
    bankCredits,
    bankDebits,
    btcInflowToCash,
    bankClosing,
    cashReceipts,
    cashExpenses,
    cashDrawings,
    cashClosing,
    totalBalance: roundPKR(bankClosing + cashClosing),
    totalContract: roundPKR(totalContract),
    totalSoftware: roundPKR(totalSoftware),
    totalOther: roundPKR(totalOther),
    totalExpenses: roundPKR(expenses.reduce((s, e) => s + toNumber(e.amount), 0)),
    donationOpening,
    donationAccrued,
    donationPaid,
    donationPayable,
    custodyBreakdown: Array.from(custodyMap.entries()).map(([holder, amount]) => ({
      holder,
      amount,
    })),
    missingSlaCustomers,
    anomaliesCount,
    reviewCount,
  };
}
