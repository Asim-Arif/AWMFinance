import { PrismaClient } from "@prisma/client";
import fs from "fs";
import path from "path";

const prisma = new PrismaClient();

async function main() {
  const snapshot = {
    customers: await prisma.customer.findMany({ orderBy: { id: "asc" } }),
    customerAliases: await prisma.customerAlias.findMany({ orderBy: { id: "asc" } }),
    teamMembers: await prisma.teamMember.findMany({ orderBy: { id: "asc" } }),
    sdProjects: await prisma.sdProject.findMany({ orderBy: { id: "asc" } }),
    uploadBatches: await prisma.uploadBatch.findMany({
      orderBy: { id: "asc" },
      // Keep metadata; raw images can be large for initial migration, omit or keep optional
      select: {
        id: true,
        fiscalMonth: true,
        sourceType: true,
        fileName: true,
        rawAiJson: true,
        mathVerified: true,
        mathSummary: true,
        status: true,
        createdAt: true,
      },
    }),
    bankTransactions: await prisma.bankTransaction.findMany({ orderBy: { id: "asc" } }),
    incomeReceipts: await prisma.incomeReceipt.findMany({ orderBy: { id: "asc" } }),
    incomeAllocations: await prisma.incomeAllocation.findMany({ orderBy: { id: "asc" } }),
    expenseEntries: await prisma.expenseEntry.findMany({ orderBy: { id: "asc" } }),
    partnerDrawings: await prisma.partnerDrawing.findMany({ orderBy: { id: "asc" } }),
    monthlyClosings: await prisma.monthlyClosing.findMany({ orderBy: { id: "asc" } }),
    asimPayouts: await prisma.asimPayout.findMany({ orderBy: { id: "asc" } }),
  };

  const outPath = path.join(process.cwd(), "prisma", "snapshot.json");
  fs.writeFileSync(outPath, JSON.stringify(snapshot, null, 2));
  console.log(`✓ Exported snapshot to ${outPath}`);
  console.log({
    customers: snapshot.customers.length,
    sdProjects: snapshot.sdProjects.length,
    bankTransactions: snapshot.bankTransactions.length,
    incomeReceipts: snapshot.incomeReceipts.length,
    expenseEntries: snapshot.expenseEntries.length,
    monthlyClosings: snapshot.monthlyClosings.length,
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
