import { PrismaClient } from "@prisma/client";
import fs from "fs";
import path from "path";

const prisma = new PrismaClient();

async function main() {
  const inPath = path.join(process.cwd(), "prisma", "snapshot.json");
  if (!fs.existsSync(inPath)) {
    throw new Error("prisma/snapshot.json not found. Run export-sqlite-snapshot.ts first.");
  }
  const s = JSON.parse(fs.readFileSync(inPath, "utf8"));

  console.log("Restoring verified FY 26-27 snapshot into PostgreSQL (Neon)...");

  if (s.customers.length) await prisma.customer.createMany({ data: s.customers, skipDuplicates: true });
  if (s.customerAliases.length) await prisma.customerAlias.createMany({ data: s.customerAliases, skipDuplicates: true });
  if (s.teamMembers.length) await prisma.teamMember.createMany({ data: s.teamMembers, skipDuplicates: true });
  if (s.sdProjects.length) await prisma.sdProject.createMany({ data: s.sdProjects, skipDuplicates: true });
  if (s.uploadBatches.length) await prisma.uploadBatch.createMany({ data: s.uploadBatches, skipDuplicates: true });
  if (s.bankTransactions.length) await prisma.bankTransaction.createMany({ data: s.bankTransactions, skipDuplicates: true });
  if (s.incomeReceipts.length) await prisma.incomeReceipt.createMany({ data: s.incomeReceipts, skipDuplicates: true });
  const validReceiptIds = new Set(s.incomeReceipts.map((r: { id: number }) => r.id));
  const validAllocations = s.incomeAllocations.filter((a: { receiptId: number }) =>
    validReceiptIds.has(a.receiptId)
  );
  if (validAllocations.length) await prisma.incomeAllocation.createMany({ data: validAllocations, skipDuplicates: true });
  if (s.expenseEntries.length) await prisma.expenseEntry.createMany({ data: s.expenseEntries, skipDuplicates: true });
  if (s.partnerDrawings.length) await prisma.partnerDrawing.createMany({ data: s.partnerDrawings, skipDuplicates: true });
  if (s.monthlyClosings.length) await prisma.monthlyClosing.createMany({ data: s.monthlyClosings, skipDuplicates: true });
  if (s.asimPayouts.length) await prisma.asimPayout.createMany({ data: s.asimPayouts, skipDuplicates: true });

  // Reset PostgreSQL autoincrement sequences so future inserts never collide
  const tables = [
    "Customer",
    "CustomerAlias",
    "TeamMember",
    "SdProject",
    "UploadBatch",
    "BankTransaction",
    "IncomeReceipt",
    "IncomeAllocation",
    "ExpenseEntry",
    "PartnerDrawing",
    "MonthlyClosing",
    "AsimPayout",
  ];
  for (const t of tables) {
    await prisma.$executeRawUnsafe(
      `SELECT setval(pg_get_serial_sequence('"${t}"', 'id'), COALESCE((SELECT MAX(id) FROM "${t}"), 1), true);`
    );
  }

  console.log("✓ All tables restored & sequences synced in Neon PostgreSQL!");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
