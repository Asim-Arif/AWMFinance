import { GoogleGenAI } from "@google/genai";
import crypto from "crypto";
import { z } from "zod";
import { roundPKR } from "./money";

const BankRowSchema = z.object({
  postDate: z.string(), // YYYY-MM-DD
  valueDate: z.string().nullable().optional(),
  description: z.string(),
  chequeNo: z.string().nullable().optional(),
  debit: z.number().default(0),
  credit: z.number().default(0),
  balance: z.number().default(0),
  confidence: z.number().min(0).max(1).default(0.95),
});

const IncomeRowSchema = z.object({
  date: z.string().nullable().optional(), // YYYY-MM-DD
  customer: z.string(),
  type: z.string().default("SLA"), // SLA, Software, Visit, MR, Machine, Other
  amount: z.number(),
  paymentMode: z.enum(["CASH", "CHEQUE", "ONLINE"]).default("CASH"),
  chequeNo: z.string().nullable().optional(),
  collectedBy: z.string().nullable().optional(),
  givenTo: z.string().nullable().optional(),
  isPosted: z.boolean().default(false),
  monthsCount: z.number().int().min(1).default(1),
  note: z.string().nullable().optional(),
  confidence: z.number().min(0).max(1).default(0.9),
});

const ExpenseRowSchema = z.object({
  date: z.string().nullable().optional(), // YYYY-MM-DD
  expense: z.string(),
  description: z.string().nullable().optional(),
  amount: z.number(),
  paidBy: z.string().nullable().optional(),
  isPosted: z.boolean().default(false),
  confidence: z.number().min(0).max(1).default(0.9),
});

export const ExtractionResultSchema = z.object({
  sourceType: z.enum(["BANK_PHOTO", "INCOME_PHOTO", "EXPENSE_PHOTO"]),
  detectedMonth: z.string().nullable().optional(), // YYYY-MM
  marginNotes: z.array(z.string()).default([]),
  openingBalance: z.number().nullable().optional(),
  closingBalance: z.number().nullable().optional(),
  totalDebit: z.number().nullable().optional(),
  totalCredit: z.number().nullable().optional(),
  bankRows: z.array(BankRowSchema).default([]),
  incomeRows: z.array(IncomeRowSchema).default([]),
  expenseRows: z.array(ExpenseRowSchema).default([]),
});

export type ExtractionResult = z.infer<typeof ExtractionResultSchema>;

export interface VerifiedBankRow extends z.infer<typeof BankRowSchema> {
  fingerprintHash: string;
  txType: string;
  mathError: string | null;
}

export function classifyBankTxType(desc: string, debit: number): string {
  const d = desc.toUpperCase();
  if (d.includes("RETURN") || d.includes("CLG CHQ RETURN")) return "RETURN";
  if (d.includes("SWIFT")) return "SWIFT";
  if (d.includes("RAAST")) return "RAAST";
  if (d.includes("INTER BANK") || d.includes("IBFT") || d.includes("ATM FUNDS") || d.includes("IB-ALFA")) return "IBFT";
  if (d.includes("CASH WITHDRAWAL")) return "BTC";
  if (debit > 0 && d.includes("AC TRANSFER")) return "FEE";
  if (debit > 0 && (d.includes("INWARD CLEARING") || d.includes("OUTWARD CHEQUE") || d.includes("INTCITY"))) return "BTC";
  return "DEPOSIT";
}

export function computeBankFingerprint(
  postDate: string,
  chequeNo: string | null | undefined,
  debit: number,
  credit: number,
  balance: number
): string {
  const normChq = (chequeNo || "").replace(/\D/g, "").replace(/^0+/, "");
  const payload = `${postDate}|${normChq}|${roundPKR(debit).toFixed(2)}|${roundPKR(credit).toFixed(2)}|${roundPKR(balance).toFixed(2)}`;
  return crypto.createHash("sha256").update(payload).digest("hex").slice(0, 32);
}

/**
 * Deterministic row-by-row balance verification for Bank Statement photos.
 * Catches even a 1-digit OCR error automatically.
 */
export function verifyBankExtraction(result: ExtractionResult): {
  verified: boolean;
  summary: string;
  rows: VerifiedBankRow[];
} {
  let prevBalance = result.openingBalance ?? null;
  let errorCount = 0;
  let sumDebit = 0;
  let sumCredit = 0;

  const rows: VerifiedBankRow[] = result.bankRows.map((row) => {
    const debit = Math.abs(roundPKR(row.debit || 0));
    const credit = Math.abs(roundPKR(row.credit || 0));
    const balance = roundPKR(row.balance || 0);
    sumDebit = roundPKR(sumDebit + debit);
    sumCredit = roundPKR(sumCredit + credit);

    let mathError: string | null = null;
    if (prevBalance !== null) {
      const expected = roundPKR(prevBalance - debit + credit);
      if (Math.abs(expected - balance) > 0.05) {
        mathError = `Math mismatch: expected balance ${expected.toLocaleString("en-PK")} (prev ${prevBalance.toLocaleString("en-PK")} - ${debit} + ${credit}), OCR read ${balance.toLocaleString("en-PK")}`;
        errorCount++;
      }
    }
    prevBalance = balance;

    return {
      ...row,
      debit,
      credit,
      balance,
      txType: classifyBankTxType(row.description, debit),
      fingerprintHash: computeBankFingerprint(row.postDate, row.chequeNo, debit, credit, balance),
      mathError,
    };
  });

  const issues: string[] = [];
  if (errorCount > 0) issues.push(`${errorCount} row balance mismatch(es)`);
  if (result.closingBalance != null && prevBalance != null) {
    if (Math.abs(roundPKR(result.closingBalance) - prevBalance) > 0.05) {
      issues.push(`Final row balance (${prevBalance}) ≠ statement Closing Balance (${result.closingBalance})`);
    }
  }
  if (result.totalCredit != null && Math.abs(roundPKR(result.totalCredit) - sumCredit) > 0.05) {
    issues.push(`Sum of credits (${sumCredit}) ≠ statement Total Credit (${result.totalCredit})`);
  }
  if (result.totalDebit != null && Math.abs(Math.abs(roundPKR(result.totalDebit)) - sumDebit) > 0.05) {
    issues.push(`Sum of debits (${sumDebit}) ≠ statement Total Debit (${Math.abs(roundPKR(result.totalDebit))})`);
  }

  return {
    verified: issues.length === 0 && rows.length > 0,
    summary:
      issues.length === 0
        ? `100% Math Verified (${rows.length} rows, Credits: ${sumCredit.toLocaleString("en-PK")}, Debits: ${sumDebit.toLocaleString("en-PK")})`
        : `Verification Warning: ${issues.join("; ")}`,
    rows,
  };
}

const EXTRACTION_PROMPT = `You are a precision financial document OCR engine for AWM Systems Inc. (Pakistan, currency PKR).
Classify the uploaded image into one of:
1. "BANK_PHOTO" — A Bank Alfalah (or bank) account statement screen photo showing columns: Post Date, Description, Cheque/Inst #, Value Date, Debit Amount, Credit Amount, Balance, Opening Balance, Closing Balance, Total.
2. "INCOME_PHOTO" — A handwritten "Income Report" table showing columns: Date, Customer, Type (SLA/Software/Visit/MR/Machine), Amount, Cash/Chq/Online, T/Member (collector), Given To (custodian or Bank/Online), Posted (signature/cheque number/note).
3. "EXPENSE_PHOTO" — A handwritten "Expense Report" table showing columns: Date, Expense, Description, Amount, T/Member, Posted.

CRITICAL ACCURACY RULES:
- Return ONLY valid JSON matching the requested schema. No markdown fences.
- Convert all dates to YYYY-MM-DD. Note Pakistan date format is DD/MM/YY (e.g. 01/10/26 = 2026-10-01, 17/10/26 = 2026-10-17). If a sheet header specifies a month (e.g. "Nov-26"), resolve ambiguous numeric dates (like 11/7/26 vs 7/11/26) to stay inside that sheet's month rather than flipping day/month into another month. If a row's date cell is blank, inherit the previous row's date or null.
- Amounts must be pure numbers (strip commas, "/-", "Rs."). Watch carefully for handwritten zeros (e.g., 25,000 vs 2,500) and set confidence < 0.75 if any digit or name is hard to read.
- For INCOME_PHOTO:
  - If "Cash/Chq" says "chq" or "cheque", set paymentMode="CHEQUE". If "online", set paymentMode="ONLINE". Otherwise "CASH".
  - Check the "Posted" column for cheque numbers (e.g. 1348703133, 36318719, 111802327) or multi-cheque notes ("3 chqs each = 40,456") and put them in chequeNo / note.
  - If a row says "2 months" or "3 months", set monthsCount to 2 or 3.
  - Capture any handwritten margin notes at the top or bottom of the page (like "Cash Imran 50k 17/10/26") in marginNotes.
  - For Visit / Machine / Other rows, ALWAYS preserve the exact customer/party name written in the Customer column (e.g. "Atlantic", "Proximo", "Richa") — NEVER replace it with "Others / Visits".
  - If "Given To" has a vertical line or bracket spanning multiple rows to "Arfan" or a signature, carry that Given To value to all spanned rows.
- For BANK_PHOTO:
  - Extract openingBalance, closingBalance, totalDebit, totalCredit, and every transaction row with exact decimal precision (including paisas like .57).
  - Keep Cheque/Inst # as a string (preserving digits).

Return JSON with this exact shape:
{
  "sourceType": "BANK_PHOTO" | "INCOME_PHOTO" | "EXPENSE_PHOTO",
  "detectedMonth": "YYYY-MM" | null,
  "marginNotes": string[],
  "openingBalance": number | null,
  "closingBalance": number | null,
  "totalDebit": number | null,
  "totalCredit": number | null,
  "bankRows": [{ "postDate": "YYYY-MM-DD", "valueDate": "YYYY-MM-DD"|null, "description": string, "chequeNo": string|null, "debit": number, "credit": number, "balance": number, "confidence": number }],
  "incomeRows": [{ "date": "YYYY-MM-DD"|null, "customer": string, "type": string, "amount": number, "paymentMode": "CASH"|"CHEQUE"|"ONLINE", "chequeNo": string|null, "collectedBy": string|null, "givenTo": string|null, "isPosted": boolean, "monthsCount": number, "note": string|null, "confidence": number }],
  "expenseRows": [{ "date": "YYYY-MM-DD"|null, "expense": string, "description": string|null, "amount": number, "paidBy": string|null, "isPosted": boolean, "confidence": number }]
}`;

export async function extractDocumentFromImage(
  base64Data: string,
  mimeType: string,
  knownCustomers: string[] = []
): Promise<ExtractionResult> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      "GEMINI_API_KEY is not set in .env. Add your Gemini API key from Google AI Studio (covered by your Google AI Pro $10/mo credit)."
    );
  }

  const customerHint =
    knownCustomers.length > 0
      ? `\n\nKNOWN CUSTOMERS LIST (when reading handwritten customer names on Income Reports, map them to the closest exact spelling from this list if clearly matching):\n${knownCustomers.join(", ")}`
      : "";

  const ai = new GoogleGenAI({ apiKey });
  const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
  const response = await ai.models.generateContent({
    model,
    contents: [
      {
        role: "user",
        parts: [
          { text: EXTRACTION_PROMPT + customerHint },
          {
            inlineData: {
              mimeType,
              data: base64Data,
            },
          },
        ],
      },
    ],
    config: {
      responseMimeType: "application/json",
      temperature: 0.1,
    },
  });

  const text = response.text?.trim() || "";
  if (!text) {
    throw new Error("Gemini returned an empty response for this image.");
  }

  const cleaned = text.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
  const parsed = JSON.parse(cleaned);
  return ExtractionResultSchema.parse(parsed);
}
