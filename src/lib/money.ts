import { Prisma } from "@prisma/client";

export type MoneyInput = number | string | Prisma.Decimal | null | undefined;

export function toNumber(val: MoneyInput): number {
  if (val === null || val === undefined || val === "") return 0;
  if (typeof val === "number") return Number.isFinite(val) ? val : 0;
  if (typeof val === "string") {
    const cleaned = val.replace(/[^0-9.-]/g, "");
    const n = parseFloat(cleaned);
    return Number.isFinite(n) ? n : 0;
  }
  return Number(val.toString());
}

/** Round cleanly to 2 decimal places (paisas) to avoid IEEE-754 drift */
export function roundPKR(val: number): number {
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

export function formatPKR(val: MoneyInput, showDecimals = false): string {
  const num = roundPKR(toNumber(val));
  const hasFraction = Math.abs(num % 1) > 0.001;
  return new Intl.NumberFormat("en-PK", {
    minimumFractionDigits: showDecimals || hasFraction ? 2 : 0,
    maximumFractionDigits: showDecimals || hasFraction ? 2 : 0,
  }).format(num);
}

const MONTH_NAMES = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

/** Converts "2026-10" -> "Oct, 26" */
export function formatFiscalMonth(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  if (!y || !m || m < 1 || m > 12) return ym;
  return `${MONTH_NAMES[m - 1]}, ${String(y).slice(-2)}`;
}

/** Converts "2026-10" -> Fiscal Year "26-27" (Jul–Jun) */
export function getFiscalYear(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  if (!y || !m) return "26-27";
  const startYear = m >= 7 ? y : y - 1;
  const endYear = startYear + 1;
  return `${String(startYear).slice(-2)}-${String(endYear).slice(-2)}`;
}

/** Returns the 12 YYYY-MM months for a fiscal year like "26-27" (Jul 2026 .. Jun 2027) */
export function getFiscalYearMonths(fy: string): string[] {
  const [startTwo] = fy.split("-").map(Number);
  const startYear = 2000 + startTwo;
  const months: string[] = [];
  for (let i = 0; i < 12; i++) {
    const m = ((6 + i) % 12) + 1;
    const y = m >= 7 ? startYear : startYear + 1;
    months.push(`${y}-${String(m).padStart(2, "0")}`);
  }
  return months;
}

/** Returns previous YYYY-MM month */
export function getPreviousMonth(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  if (m === 1) return `${y - 1}-12`;
  return `${y}-${String(m - 1).padStart(2, "0")}`;
}

/** Returns next YYYY-MM month */
export function getNextMonth(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  if (m === 12) return `${y + 1}-01`;
  return `${y}-${String(m + 1).padStart(2, "0")}`;
}

/** Suffix-aware cheque number match (e.g. paper "1348703133" vs bank "8703133") */
export function chequeNumbersMatch(a?: string | null, b?: string | null): boolean {
  if (!a || !b) return false;
  const ca = a.replace(/\D/g, "").replace(/^0+/, "");
  const cb = b.replace(/\D/g, "").replace(/^0+/, "");
  if (!ca || !cb || ca.length < 4 || cb.length < 4) return false;
  return ca === cb || ca.endsWith(cb) || cb.endsWith(ca);
}

/** Normalize customer name for fuzzy matching */
export function normalizeName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .trim();
}
