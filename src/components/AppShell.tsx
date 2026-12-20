"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  ScanLine,
  Scale,
  Grid3X3,
  Landmark,
  Download,
  ShieldCheck,
  Calendar,
  UserCheck,
  BookUser,
  ClockAlert,
} from "lucide-react";
import { formatFiscalMonth, getFiscalYear, getFiscalYearMonths } from "@/lib/money";

const NAV_ITEMS = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/reconcile", label: "Photo Intake & Audit", icon: ScanLine },
  { href: "/closing", label: "Monthly Closing", icon: Scale },
  { href: "/matrix", label: "Contracts Matrix", icon: Grid3X3 },
  { href: "/pending-sla", label: "Pending SLA", icon: ClockAlert },
  { href: "/customers", label: "Customer Ledger", icon: BookUser },
  { href: "/ledgers", label: "Bank & SD Ledgers", icon: Landmark },
  { href: "/my-account", label: "My Account (Asim)", icon: UserCheck },
];

const ALL_FISCAL_YEARS = ["26-27", "25-26", "24-25", "23-24", "22-23", "21-22", "20-21"];

interface AppShellProps {
  month: string;
  onMonthChange?: (m: string) => void;
  fiscalYear?: string;
  onFiscalYearChange?: (fy: string) => void;
  allowAllFy?: boolean;
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}

export function AppShell({
  month,
  onMonthChange,
  fiscalYear,
  onFiscalYearChange,
  allowAllFy = false,
  title,
  subtitle,
  actions,
  children,
}: AppShellProps) {
  const pathname = usePathname();
  const activeFy = fiscalYear || (month === "ALL" ? "26-27" : getFiscalYear(month));
  const fyMonths = getFiscalYearMonths(activeFy);
  const linkMonth = month === "ALL" ? (activeFy === "26-27" ? "2026-10" : fyMonths[0]) : month;

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-slate-50/90">
      {/* Sidebar */}
      <aside className="w-full lg:w-64 lg:min-h-screen bg-white border-b lg:border-b-0 lg:border-r border-slate-200/80 flex flex-col shrink-0">
        <div className="px-5 py-5 flex items-center gap-3 border-b border-slate-100">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-600 to-violet-600 flex items-center justify-center text-white font-bold text-sm shadow-sm">
            AW
          </div>
          <div>
            <div className="text-sm font-bold tracking-tight text-slate-900">
              AWM Finance
            </div>
            <div className="text-[11px] font-medium text-slate-400 flex items-center gap-1">
              <ShieldCheck className="w-3 h-3 text-emerald-500" />
              Private Audit Ledger
            </div>
          </div>
        </div>

        <nav className="p-3 flex lg:flex-col gap-1 overflow-x-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={`${item.href}?month=${linkMonth}`}
                className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all whitespace-nowrap ${
                  active
                    ? "bg-indigo-50 text-indigo-700 shadow-2xs ring-1 ring-indigo-100"
                    : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                }`}
              >
                <Icon className={`w-4 h-4 ${active ? "text-indigo-600" : "text-slate-400"}`} />
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="hidden lg:block mt-auto p-4 border-t border-slate-100">
          <a
            href={`/api/export?month=${linkMonth}`}
            className="w-full flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors shadow-xs"
          >
            <Download className="w-3.5 h-3.5" />
            Export Excel Backup
          </a>
          <p className="mt-2.5 text-[11px] text-center text-slate-400">
            100% Exact PKR • FY {activeFy}
          </p>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-20 bg-white/85 backdrop-blur-md border-b border-slate-200/80 px-6 py-4 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-lg font-bold tracking-tight text-slate-900">{title}</h1>
            {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
          </div>

          <div className="flex items-center gap-2.5">
            {onMonthChange && (
              <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200/90 rounded-xl px-2.5 py-1.5">
                <Calendar className="w-3.5 h-3.5 text-slate-400" />
                <select
                  value={activeFy}
                  onChange={(e) => {
                    const nextFy = e.target.value;
                    if (onFiscalYearChange) {
                      onFiscalYearChange(nextFy);
                    }
                    if (allowAllFy && month === "ALL") {
                      return;
                    }
                    const nextMonths = getFiscalYearMonths(nextFy);
                    onMonthChange(nextFy === "26-27" ? "2026-10" : nextMonths[0]);
                  }}
                  className="bg-transparent text-xs font-bold text-indigo-700 focus:outline-none cursor-pointer pr-1 border-r border-slate-200"
                  title="Switch Fiscal Year"
                >
                  {ALL_FISCAL_YEARS.map((fy) => (
                    <option key={fy} value={fy}>
                      FY {fy}
                    </option>
                  ))}
                </select>
                <select
                  value={month}
                  onChange={(e) => onMonthChange(e.target.value)}
                  className="bg-transparent text-xs font-semibold text-slate-700 focus:outline-none cursor-pointer pl-1"
                >
                  {allowAllFy && <option value="ALL">Full FY {activeFy}</option>}
                  {fyMonths.map((m) => (
                    <option key={m} value={m}>
                      {formatFiscalMonth(m)}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {actions}
          </div>
        </header>

        <main className="flex-1 p-6 max-w-[1600px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
