import * as XLSX from "xlsx";
import { PrismaClient } from "@prisma/client";
import path from "path";
import fs from "fs";

const prisma = new PrismaClient();

const DEFAULT_SUMMARY_PATH =
  process.argv[2] ||
  "C:/Users/asimj/.gemini/antigravity/brain/8e9832c0-f03f-4053-a754-8418f09a275a/.user_uploaded/media_1797701677986_827f7c2e.xlsx";

const DEFAULT_INCEXP_PATH =
  process.argv[3] ||
  "C:/Users/asimj/.gemini/antigravity/brain/8e9832c0-f03f-4053-a754-8418f09a275a/.user_uploaded/media_1797701678085_3bcd2596.xlsx";

const KNOWN_ALIASES: Record<string, string[]> = {
  "Dr. Frigz": ["Dr Frigz", "Frigz", "Dr.Frigz"],
  Sesil: ["Sisal", "Seisl", "SESIL"],
  Juviline: ["Juvilin", "Juvenile"],
  "Long Life": ["Lonf Life", "Long life", "Long Life Surgical"],
  "Best Pro": ["Best Pro Inc.", "BestPro", "Best pro"],
  "Mid East": ["Mod East", "Mideast"],
  "Sahi Star": ["Sahistars", "Sahi Stars"],
  Medimax: ["Madimax"],
  BJB: ["Bashir Jamil"],
  Dawn: ["Dawn?"],
  "J. Arthur": ["J.ARTHUR", "J Arthur"],
  Sawans: ["Sawana"],
  "Mark One": ["Markone Green", "Mark One"],
};

const TEAM_SEED: Array<{ name: string; role: string; defaultSalary: number }> = [
  { name: "Arfan", role: "PARTNER", defaultSalary: 275000 },
  { name: "Asim", role: "PARTNER", defaultSalary: 230000 },
  { name: "Farrukh", role: "PARTNER", defaultSalary: 0 },
  { name: "Usman", role: "CUSTODIAN", defaultSalary: 0 },
  { name: "Imran", role: "PARTNER", defaultSalary: 0 },
  { name: "Bilal", role: "STAFF", defaultSalary: 115000 },
  { name: "Mazhar", role: "COLLECTOR", defaultSalary: 100000 },
  { name: "Fazal", role: "COLLECTOR", defaultSalary: 70000 },
  { name: "Wahab", role: "COLLECTOR", defaultSalary: 70000 },
  { name: "Talha", role: "COLLECTOR", defaultSalary: 0 },
  { name: "Zeeshan", role: "COLLECTOR", defaultSalary: 0 },
  { name: "Jasim", role: "CUSTODIAN", defaultSalary: 0 },
  { name: "Shabhan", role: "STAFF", defaultSalary: 15000 },
];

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

async function main() {
  console.log("Starting AWM Finance historical import...");

  // 1. Seed Team Members
  for (const m of TEAM_SEED) {
    await prisma.teamMember.upsert({
      where: { name: m.name },
      update: { role: m.role, defaultSalary: m.defaultSalary },
      create: m,
    });
  }
  console.log(`✓ Seeded ${TEAM_SEED.length} team members`);

  // 2. Import AWM_Summary.xlsx (Monthly 26-27 + SD)
  if (fs.existsSync(DEFAULT_SUMMARY_PATH)) {
    const wb = XLSX.readFile(DEFAULT_SUMMARY_PATH);

    // 2a. Monthly 26-27 customers + SLA rates + Jul/Aug/Sep 2026 payments
    const mSheet = wb.Sheets["Monthly 26-27"];
    if (mSheet) {
      const rows = XLSX.utils.sheet_to_json<unknown[]>(mSheet, { header: 1 });
      const fyMonths = ["2026-07", "2026-08", "2026-09"]; // Completed months (Oct-26 left ready for photo audit!)
      let custCount = 0;

      // Find header row containing "Customer" and "Contract"
      let startIdx = 8;
      for (let i = 0; i < Math.min(20, rows.length); i++) {
        const r = rows[i] || [];
        if (str(r[0]).toLowerCase() === "customer") {
          startIdx = i + 1;
          break;
        }
      }

      for (let i = startIdx; i < rows.length; i++) {
        const r = rows[i] || [];
        const name = str(r[0]);
        if (!name || name.toLowerCase().includes("total") || name.toLowerCase() === "visits") {
          if (name.toLowerCase().includes("total")) break;
          continue;
        }
        const slaRate = num(r[1]);
        const customer = await prisma.customer.upsert({
          where: { name },
          update: { defaultSlaRate: slaRate, isActiveSla: slaRate > 0 },
          create: {
            name,
            defaultSlaRate: slaRate,
            isActiveSla: slaRate > 0,
            billingCycle: "MONTHLY",
          },
        });
        custCount++;

        // Import completed months Jul, Aug, Sep 2026 into income_receipts + allocations (idempotent via notes tag)
        for (let mIdx = 0; mIdx < fyMonths.length; mIdx++) {
          const amt = num(r[2 + mIdx]);
          if (amt > 0) {
            const fm = fyMonths[mIdx];
            const tag = `EXCEL_IMPORT:${fm}:${customer.id}:SLA`;
            const existing = await prisma.incomeReceipt.findFirst({ where: { notes: tag } });
            if (!existing) {
              const [y, m] = fm.split("-").map(Number);
              await prisma.incomeReceipt.create({
                data: {
                  receiptDate: new Date(y, m - 1, 15),
                  fiscalMonth: fm,
                  customerId: customer.id,
                  rawCustomerName: customer.name,
                  paymentMode: "CASH",
                  totalAmount: amt,
                  isPostedOnSheet: true,
                  reconcileStatus: "MATCHED",
                  notes: tag,
                  allocations: {
                    create: {
                      category: "SLA",
                      amount: amt,
                      coverageMonth: fm,
                    },
                  },
                },
              });
            }
          }
        }
      }
      console.log(`✓ Imported ${custCount} customers & Jul–Sep 2026 SLA matrix from Monthly 26-27`);
    }

    // 2b. SD Sheet (all open-balance + latest 40 projects so active software projects are live)
    const sdSheet = wb.Sheets["SD"];
    if (sdSheet) {
      const rows = XLSX.utils.sheet_to_json<unknown[]>(sdSheet, { header: 1 });
      let sdCount = 0;
      const validRows: Array<{ rowNum: number; r: unknown[] }> = [];
      for (let idx = 4; idx < rows.length; idx++) {
        const r = rows[idx];
        if (!Array.isArray(r)) continue;
        const ord = str(r[1]);
        const party = str(r[3]);
        const net = num(r[7]);
        if (ord && party && net > 0 && ord.toUpperCase().startsWith("SD")) {
          validRows.push({ rowNum: idx + 1, r });
        }
      }

      const recentStart = Math.max(0, validRows.length - 40);
      for (let i = 0; i < validRows.length; i++) {
        const { rowNum, r } = validRows[i];
        const netAmount = num(r[7]);
        const recovered = num(r[8]);
        const balance = netAmount - recovered;
        if (i < recentStart && balance <= 0) continue;

        const baseOrd = str(r[1]);
        const uniqueOrderNo = `${baseOrd}-R${rowNum}`;
        const partyName = str(r[3]);
        const description = str(r[4]) || "Software Project";
        const status = balance <= 0 ? "COMPLETED" : "ACTIVE";
        await prisma.sdProject.upsert({
          where: { orderNo: uniqueOrderNo },
          update: {
            partyName,
            description,
            projectAmount: num(r[5]) || netAmount,
            referralAmount: num(r[6]),
            netAmount,
            recoveredBase: recovered,
            startMonth: str(r[10]) || null,
            developer: str(r[12]) || null,
            remarks: str(r[11]) || null,
            status,
          },
          create: {
            orderNo: uniqueOrderNo,
            partyName,
            projectType: str(r[2]) || "Software",
            description,
            projectAmount: num(r[5]) || netAmount,
            referralAmount: num(r[6]),
            netAmount,
            recoveredBase: recovered,
            startMonth: str(r[10]) || null,
            developer: str(r[12]) || null,
            remarks: str(r[11]) || null,
            status,
          },
        });
        sdCount++;
      }
      console.log(`✓ Imported ${sdCount} active/recent SD software projects`);
    }
  } else {
    console.warn("Summary workbook not found at:", path.resolve(DEFAULT_SUMMARY_PATH));
  }

  // 3. Seed Customer Aliases
  let aliasCount = 0;
  for (const [canonical, aliases] of Object.entries(KNOWN_ALIASES)) {
    const cust = await prisma.customer.upsert({
      where: { name: canonical },
      update: {},
      create: { name: canonical, defaultSlaRate: 0, isActiveSla: false },
    });
    for (const a of aliases) {
      await prisma.customerAlias.upsert({
        where: { aliasName: a },
        update: { customerId: cust.id },
        create: { customerId: cust.id, aliasName: a },
      });
      aliasCount++;
    }
  }
  console.log(`✓ Seeded ${aliasCount} customer spelling aliases`);

  // 4. Import Sep, 26 & Oct, 26 Monthly Closing Openings from AWM_Income_Expense
  if (fs.existsSync(DEFAULT_INCEXP_PATH)) {
    const wb = XLSX.readFile(DEFAULT_INCEXP_PATH);
    const sep = wb.Sheets["Sep, 26"];
    if (sep) {
      const bankFwd = num(sep["L3"]?.v);
      const cashFwd = num(sep["L5"]?.v);
      const bankClose = num(sep["L8"]?.v);
      const cashClose = num(sep["L7"]?.v);
      const donPayable = num(sep["L9"]?.v);

      await prisma.monthlyClosing.upsert({
        where: { fiscalMonth: "2026-09" },
        update: {
          bankOpening: bankFwd,
          cashOpening: cashFwd,
          donationOpening: 189170,
          isLocked: true,
          closingNotes: "Imported from Sep, 26 Excel sheet",
        },
        create: {
          fiscalYear: "26-27",
          fiscalMonth: "2026-09",
          bankOpening: bankFwd,
          cashOpening: cashFwd,
          donationOpening: 189170,
          isLocked: true,
          closingNotes: "Imported from Sep, 26 Excel sheet",
        },
      });

      // Seed Oct, 26 opening balances from Sep, 26 closing balances
      await prisma.monthlyClosing.upsert({
        where: { fiscalMonth: "2026-10" },
        update: {
          bankOpening: bankClose,
          cashOpening: cashClose,
          donationOpening: donPayable,
          isLocked: false,
          closingNotes: "Opening carried forward from Sep, 26 closing",
        },
        create: {
          fiscalYear: "26-27",
          fiscalMonth: "2026-10",
          bankOpening: bankClose,
          cashOpening: cashClose,
          donationOpening: donPayable,
          isLocked: false,
          closingNotes: "Opening carried forward from Sep, 26 closing",
        },
      });
      console.log(
        `✓ Seeded Monthly Closings (Oct-26 Opening: Bank=${bankClose.toLocaleString()}, Cash=${cashClose.toLocaleString()}, Donation=${donPayable.toLocaleString()})`
      );
    }
  }

  console.log("Historical import complete!");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
