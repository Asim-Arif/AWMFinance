import * as XLSX from "xlsx";
import crypto from "crypto";
import { PrismaClient } from "@prisma/client";
import { getFiscalYear, normalizeName, roundPKR } from "../src/lib/money";

const prisma = new PrismaClient();

const INCEXP_PATH =
  process.argv[2] ||
  "C:/Users/asimj/.gemini/antigravity/brain/8e9832c0-f03f-4053-a754-8418f09a275a/.user_uploaded/media_1797701678085_3bcd2596.xlsx";

// Preserve already-verified FY 26-27 months (Jul, Aug, Sep, Oct 2026)
const SKIP_MONTHS = new Set(["2026-07", "2026-08", "2026-09", "2026-10"]);

const MONTH_MAP: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, june: 6,
  jul: 7, july: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

function parseSheetMonth(sheetName: string): string | null {
  const m = sheetName.trim().match(/^([A-Za-z]+)[,\s-]+(\d{2,4})$/);
  if (!m) return null;
  const mon = MONTH_MAP[m[1].toLowerCase()];
  if (!mon) return null;
  const yRaw = Number(m[2]);
  const year = yRaw < 100 ? 2000 + yRaw : yRaw;
  return `${year}-${String(mon).padStart(2, "0")}`;
}

function num(v: unknown): number {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") {
    const n = parseFloat(v.replace(/[^0-9.-]/g, ""));
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
}

function str(v: unknown): string {
  return v === null || v === undefined ? "" : String(v).trim();
}

function mapIncomeCat(raw: string): string {
  const s = raw.toUpperCase();
  if (s.includes("SOFT")) return "SOFTWARE";
  if (s.includes("VISIT")) return "VISIT";
  if (s.includes("MACH")) return "MACHINE";
  if (s.includes("MR")) return "MR";
  if (s.includes("CONT") || s.includes("SLA")) return "SLA";
  return "OTHER";
}

function mapExpenseCat(desc: string, rawCat: string): string {
  const d = desc.toUpperCase();
  const c = rawCat.toUpperCase();
  if (c.includes("SALAR") || d.startsWith("SALARY")) return "SALARY";
  if (c.includes("DONAT") || d.includes("DONATION")) return "DONATION_PAID";
  if (d.includes("RENT")) return "RENT";
  if (c.includes("HARDW") || d.includes("LAPTOP") || d.includes("CHARGER")) return "HARDWARE";
  if (c.includes("BONUS")) return "BONUS";
  return "OFFICE";
}

function mapBankExpType(desc: string): string {
  const d = desc.toUpperCase();
  if (d.includes("BTC") || d.includes("BANK TO CASH") || d.includes("ARFAN") || d.includes("CASH")) return "BTC";
  if (d.includes("RENT")) return "RENT";
  if (d.includes("DONAT") || d.includes("AGOSH") || d.includes("MINHAJ")) return "DONATION";
  if (d.includes("CHARGE") || d.includes("DEDUCT") || d.includes("TAX") || d.includes("FEE")) return "FEE";
  return "BTC";
}

async function main() {
  console.log("Loading AWM_Income_Expense_All_24-25.xlsx (Jul-20 to Jun-26) into Neon...");
  const wb = XLSX.readFile(INCEXP_PATH);

  // Build in-memory customer lookup map (name + aliases) for fast resolution
  const [allCustomers, allAliases] = await Promise.all([
    prisma.customer.findMany(),
    prisma.customerAlias.findMany(),
  ]);
  const custByNorm = new Map<string, number>();
  for (const c of allCustomers) custByNorm.set(normalizeName(c.name), c.id);
  for (const a of allAliases) custByNorm.set(normalizeName(a.aliasName), a.customerId);

  function resolveCust(raw: string): number | null {
    const n = normalizeName(raw);
    if (!n) return null;
    if (custByNorm.has(n)) return custByNorm.get(n)!;
    // Strip common suffixes like "- Contract", "MR"
    const stripped = normalizeName(raw.replace(/-\s*contract/i, "").replace(/\bmr\b/i, ""));
    if (stripped && custByNorm.has(stripped)) return custByNorm.get(stripped)!;
    return null;
  }

  let monthsImported = 0;
  let totalExpenses = 0;
  let totalReceipts = 0;
  let totalBankTxs = 0;

  for (const sheetName of wb.SheetNames) {
    const fm = parseSheetMonth(sheetName);
    if (!fm || SKIP_MONTHS.has(fm)) {
      console.log(`  ↷ Skipping ${sheetName} (${fm || "non-month"})`);
      continue;
    }

    // Check if this historical month was already imported (idempotent!)
    const existingClosing = await prisma.monthlyClosing.findUnique({ where: { fiscalMonth: fm } });
    if (existingClosing && existingClosing.closingNotes?.startsWith("HIST_IMPORT:")) {
      console.log(`  ✓ Already imported ${sheetName} (${fm})`);
      continue;
    }

    const ws = wb.Sheets[sheetName];
    const fy = getFiscalYear(fm);
    const defaultDate = new Date(`${fm}-15T12:00:00Z`);
    const firstDate = new Date(`${fm}-01T12:00:00Z`);

    // 1. Collect Expenses (cols B, C, D up to Total row)
    const expRows: Array<{
      expenseDate: Date;
      fiscalMonth: string;
      category: string;
      description: string;
      amount: number;
      paymentMode: string;
      isPostedOnSheet: boolean;
      reconcileStatus: string;
    }> = [];

    for (let r = 3; r <= 65; r++) {
      const desc = str(ws[`B${r}`]?.v);
      const amt = num(ws[`C${r}`]?.v);
      const rawCat = str(ws[`D${r}`]?.v);
      if (desc.toLowerCase() === "total") break;
      if (!desc || amt <= 0) continue;
      expRows.push({
        expenseDate: firstDate,
        fiscalMonth: fm,
        category: mapExpenseCat(desc, rawCat),
        description: desc,
        amount: roundPKR(amt),
        paymentMode: "CASH",
        isPostedOnSheet: true,
        reconcileStatus: "MATCHED",
      });
    }

    // 2. Collect Cash Income (cols G, H, I up to Total row)
    const cashReceipts: Array<{
      customerId: number | null;
      rawCustomerName: string;
      amount: number;
      category: string;
    }> = [];

    for (let r = 3; r <= 69; r++) {
      const party = str(ws[`G${r}`]?.v);
      const rawType = str(ws[`H${r}`]?.v);
      const amt = num(ws[`I${r}`]?.v);
      if (party.toLowerCase().startsWith("total")) break;
      if (!party || amt <= 0) continue;
      // Skip "From Bank to Cash" rows because Bank BTC debit handles cash inflow cleanly
      const pl = party.toLowerCase();
      if (pl.includes("bank to cash") || pl === "btc") continue;

      cashReceipts.push({
        customerId: resolveCust(party),
        rawCustomerName: party,
        amount: roundPKR(amt),
        category: mapIncomeCat(rawType),
      });
    }

    // 3. Collect Bank Income (cols O, P, Q rows 3..22) & Bank Expenses (cols O, P rows 25..31)
    const bankIncomeRows: Array<{
      party: string;
      amount: number;
      chq: string;
      rowIdx: number;
    }> = [];
    for (let r = 3; r <= 22; r++) {
      const party = str(ws[`O${r}`]?.v);
      const amt = num(ws[`P${r}`]?.v);
      const chq = str(ws[`Q${r}`]?.v);
      if (party.toLowerCase().startsWith("total") || party.toLowerCase() === "bank expense") break;
      if (!party || amt <= 0) continue;
      bankIncomeRows.push({ party, amount: roundPKR(amt), chq, rowIdx: r });
    }

    const bankExpRows: Array<{ desc: string; amount: number; chq: string; rowIdx: number }> = [];
    // Find "Bank Expense" header row dynamically (usually row 23 or 24)
    let bankExpStart = 25;
    for (let r = 20; r <= 32; r++) {
      if (str(ws[`O${r}`]?.v).toLowerCase().includes("bank expense")) {
        bankExpStart = r + 2;
        break;
      }
    }
    for (let r = bankExpStart; r <= bankExpStart + 8; r++) {
      const desc = str(ws[`O${r}`]?.v);
      const amt = num(ws[`P${r}`]?.v);
      const chq = str(ws[`Q${r}`]?.v);
      if (desc.toLowerCase().startsWith("total")) break;
      if (!desc || amt <= 0) continue;
      bankExpRows.push({ desc, amount: roundPKR(amt), chq, rowIdx: r });
    }

    // 4. Bulk insert Expenses
    if (expRows.length > 0) {
      await prisma.expenseEntry.createMany({ data: expRows });
      totalExpenses += expRows.length;
    }

    // 5. Insert Bank Income & Bank Expense transactions
    const bankTxsToCreate: Array<{
      postDate: Date;
      description: string;
      chequeNo: string | null;
      debit: number;
      credit: number;
      bankBalance: number;
      txType: string;
      fiscalMonth: string;
      customerId: number | null;
      note: string;
      fingerprintHash: string;
      reconcileStatus: string;
      isPosted: boolean;
    }> = [];

    for (const bi of bankIncomeRows) {
      const fp = crypto
        .createHash("sha256")
        .update(`HIST_BI|${fm}|${bi.rowIdx}|${bi.party}|${bi.amount}|${bi.chq}`)
        .digest("hex")
        .slice(0, 32);
      const isOnline = !bi.chq || bi.chq.toLowerCase().includes("online");
      bankTxsToCreate.push({
        postDate: defaultDate,
        description: isOnline ? `Online Transfer — ${bi.party}` : `Cheque Deposited — ${bi.party}`,
        chequeNo: isOnline ? null : bi.chq,
        debit: 0,
        credit: bi.amount,
        bankBalance: 0,
        txType: isOnline ? "IBFT" : "DEPOSIT",
        fiscalMonth: fm,
        customerId: resolveCust(bi.party),
        note: bi.party,
        fingerprintHash: fp,
        reconcileStatus: "MATCHED",
        isPosted: true,
      });
    }

    for (const be of bankExpRows) {
      const fp = crypto
        .createHash("sha256")
        .update(`HIST_BE|${fm}|${be.rowIdx}|${be.desc}|${be.amount}|${be.chq}`)
        .digest("hex")
        .slice(0, 32);
      bankTxsToCreate.push({
        postDate: defaultDate,
        description: be.desc,
        chequeNo: be.chq || null,
        debit: be.amount,
        credit: 0,
        bankBalance: 0,
        txType: mapBankExpType(be.desc),
        fiscalMonth: fm,
        customerId: null,
        note: be.desc,
        fingerprintHash: fp,
        reconcileStatus: "MATCHED",
        isPosted: true,
      });
    }

    if (bankTxsToCreate.length > 0) {
      await prisma.bankTransaction.createMany({ data: bankTxsToCreate, skipDuplicates: true });
      totalBankTxs += bankTxsToCreate.length;
    }

    // 6. Insert Cash + Bank Income Receipts & Allocations in a clean batch
    // (Use createMany on IncomeReceipt then fetch IDs or create inside a transaction)
    const allReceiptInputs = [
      ...cashReceipts.map((cr) => ({
        receiptDate: defaultDate,
        fiscalMonth: fm,
        customerId: cr.customerId,
        rawCustomerName: cr.rawCustomerName,
        paymentMode: "CASH",
        chequeNo: null as string | null,
        totalAmount: cr.amount,
        isPostedOnSheet: true,
        reconcileStatus: "MATCHED",
        notes: `HIST_IMPORT:${fm}`,
        cat: cr.category,
      })),
      ...bankIncomeRows.map((bi) => {
        const isOnline = !bi.chq || bi.chq.toLowerCase().includes("online");
        return {
          receiptDate: defaultDate,
          fiscalMonth: fm,
          customerId: resolveCust(bi.party),
          rawCustomerName: bi.party,
          paymentMode: isOnline ? "ONLINE" : "CHEQUE",
          chequeNo: isOnline ? null : bi.chq,
          totalAmount: bi.amount,
          isPostedOnSheet: true,
          reconcileStatus: "MATCHED",
          notes: `HIST_IMPORT:${fm}:BANK`,
          cat: bi.party.toLowerCase().includes("software") ? "SOFTWARE" : "SLA",
        };
      }),
    ];

    if (allReceiptInputs.length > 0) {
      const createdReceipts = await prisma.$transaction(
        allReceiptInputs.map((ri) =>
          prisma.incomeReceipt.create({
            data: {
              receiptDate: ri.receiptDate,
              fiscalMonth: ri.fiscalMonth,
              customerId: ri.customerId,
              rawCustomerName: ri.rawCustomerName,
              paymentMode: ri.paymentMode,
              chequeNo: ri.chequeNo,
              totalAmount: ri.totalAmount,
              isPostedOnSheet: true,
              reconcileStatus: "MATCHED",
              notes: ri.notes,
              allocations: {
                create: {
                  category: ri.cat,
                  amount: ri.totalAmount,
                  coverageMonth: fm,
                },
              },
            },
          })
        )
      );
      totalReceipts += createdReceipts.length;
    }

    // 7. Upsert MonthlyClosing from Excel L3 (BankFwd), L5 (CashFwd), O36 (DonationOpening)
    const bankOpening = roundPKR(num(ws["L3"]?.v));
    const cashOpening = roundPKR(num(ws["L5"]?.v));
    const donationOpening = roundPKR(num(ws["O36"]?.v));

    await prisma.monthlyClosing.upsert({
      where: { fiscalMonth: fm },
      update: {
        fiscalYear: fy,
        bankOpening,
        cashOpening,
        donationOpening,
        isLocked: true,
        closingNotes: `HIST_IMPORT:${sheetName}`,
      },
      create: {
        fiscalYear: fy,
        fiscalMonth: fm,
        bankOpening,
        cashOpening,
        donationOpening,
        isLocked: true,
        closingNotes: `HIST_IMPORT:${sheetName}`,
      },
    });

    monthsImported++;
    if (monthsImported % 12 === 0) {
      console.log(`  ✓ Progress: ${monthsImported} months imported (up to ${sheetName})...`);
    }
  }

  console.log(`\n✅ Historical Import Complete!`);
  console.log({
    monthsImported,
    totalExpenses,
    totalReceipts,
    totalBankTxs,
  });
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
