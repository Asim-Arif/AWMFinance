"use client";

import React, { useState } from "react";
import {
  ResponsiveContainer,
  ComposedChart,
  Area,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from "recharts";
import { formatFiscalMonth, formatPKR } from "@/lib/money";

export interface TrendPoint {
  month: string;
  sla: number;
  software: number;
  other: number;
  expenses: number;
  total: number;
}

interface MonthlyLineChartProps {
  data: TrendPoint[];
  selectedMonth: string;
  onSelectMonth: (m: string) => void;
}

function formatAxisPKR(v: number): string {
  if (v === 0) return "0";
  const abs = Math.abs(v);
  if (abs >= 1_000_000) return `${(v / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (abs >= 1_000) return `${Math.round(v / 1_000)}k`;
  return String(v);
}

const SERIES = [
  { key: "sla", label: "SLA", color: "#6366f1" },
  { key: "software", label: "Software", color: "#10b981" },
  { key: "expenses", label: "Expenses", color: "#f43f5e" },
  { key: "net", label: "Net Surplus", color: "#0f172a" },
] as const;

export function MonthlyLineChart({
  data,
  selectedMonth,
  onSelectMonth,
}: MonthlyLineChartProps) {
  const [visible, setVisible] = useState<Record<string, boolean>>({
    sla: true,
    software: true,
    expenses: true,
    net: true,
  });

  const activeMonths = data.filter((t) => t.total > 0 || t.expenses > 0);
  const ytdRev = activeMonths.reduce((s, t) => s + t.total, 0);
  const ytdExp = activeMonths.reduce((s, t) => s + t.expenses, 0);
  const ytdNet = ytdRev - ytdExp;

  const chartData = data.map((t) => {
    const hasData = t.total > 0 || t.expenses > 0;
    return {
      month: t.month,
      label: formatFiscalMonth(t.month).split(",")[0],
      sla: hasData ? t.sla : null,
      software: hasData ? t.software : null,
      expenses: hasData ? t.expenses : null,
      net: hasData ? t.total - t.expenses : null,
    };
  });

  function toggleSeries(key: string) {
    setVisible((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  return (
    <div className="mt-6 pt-5 border-t border-slate-100">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h3 className="text-sm font-bold text-slate-900">
            Monthly Performance Lines (SLA, Software, Expenses &amp; Net)
          </h3>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            YTD Revenue: <span className="font-semibold text-slate-700">Rs. {formatPKR(ytdRev)}</span>
            {" • "}YTD Expenses: <span className="font-semibold text-rose-600">Rs. {formatPKR(ytdExp)}</span>
            {" • "}YTD Net:{" "}
            <span className={`font-bold ${ytdNet >= 0 ? "text-emerald-600" : "text-rose-600"}`}>
              {ytdNet >= 0 ? "+" : ""}Rs. {formatPKR(ytdNet)}
            </span>
          </p>
        </div>

        {/* Interactive Toggle Legend Pills */}
        <div className="flex flex-wrap items-center gap-1.5">
          {SERIES.map((s) => {
            const on = visible[s.key];
            return (
              <button
                key={s.key}
                type="button"
                onClick={() => toggleSeries(s.key)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold transition-all cursor-pointer ${
                  on
                    ? "bg-slate-100 text-slate-800 ring-1 ring-slate-200/80"
                    : "bg-white text-slate-400 ring-1 ring-slate-100 opacity-60"
                }`}
              >
                <span
                  className="w-2 h-2 rounded-full"
                  style={{ backgroundColor: on ? s.color : "#cbd5e1" }}
                />
                {s.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="w-full h-[225px]">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={chartData}
            margin={{ top: 10, right: 12, left: -12, bottom: 0 }}
            onClick={(state) => {
              const payload = (state as { activePayload?: Array<{ payload?: { month?: string } }> })
                ?.activePayload?.[0]?.payload;
              if (payload?.month) onSelectMonth(payload.month);
            }}
          >
            <defs>
              <linearGradient id="slaArea" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#6366f1" stopOpacity={0.16} />
                <stop offset="100%" stopColor="#6366f1" stopOpacity={0.0} />
              </linearGradient>
              <linearGradient id="swArea" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#10b981" stopOpacity={0.16} />
                <stop offset="100%" stopColor="#10b981" stopOpacity={0.0} />
              </linearGradient>
            </defs>

            <CartesianGrid vertical={false} stroke="#f1f5f9" strokeDasharray="3 3" />
            <XAxis
              dataKey="label"
              axisLine={false}
              tickLine={false}
              tick={{ fill: "#94a3b8", fontSize: 11, fontWeight: 600 }}
              dy={6}
            />
            <YAxis
              axisLine={false}
              tickLine={false}
              tickFormatter={formatAxisPKR}
              tick={{ fill: "#94a3b8", fontSize: 11 }}
              width={48}
            />
            <Tooltip
              cursor={{ stroke: "#cbd5e1", strokeWidth: 1, strokeDasharray: "4 4" }}
              content={({ active, payload }) => {
                if (!active || !payload || payload.length === 0) return null;
                const row = payload[0]?.payload as { month: string; sla: number | null; software: number | null; expenses: number | null; net: number | null };
                if (row.sla === null && row.expenses === null) return null;
                return (
                  <div className="bg-white/95 backdrop-blur-md rounded-xl shadow-lg ring-1 ring-slate-200/90 p-3 text-xs min-w-[185px]">
                    <div className="font-bold text-slate-900 pb-1.5 mb-1.5 border-b border-slate-100 flex items-center justify-between">
                      <span>{formatFiscalMonth(row.month)}</span>
                      {row.month === selectedMonth && (
                        <span className="text-[10px] font-semibold text-indigo-600 bg-indigo-50 px-1.5 py-0.5 rounded">
                          Selected
                        </span>
                      )}
                    </div>
                    <div className="space-y-1 tabular-nums">
                      {visible.sla && row.sla !== null && (
                        <div className="flex justify-between gap-4">
                          <span className="text-slate-500 flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full bg-indigo-500" /> SLA
                          </span>
                          <span className="font-semibold text-slate-800">Rs. {formatPKR(row.sla)}</span>
                        </div>
                      )}
                      {visible.software && row.software !== null && (
                        <div className="flex justify-between gap-4">
                          <span className="text-slate-500 flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full bg-emerald-500" /> Software
                          </span>
                          <span className="font-semibold text-emerald-700">Rs. {formatPKR(row.software)}</span>
                        </div>
                      )}
                      {visible.expenses && row.expenses !== null && (
                        <div className="flex justify-between gap-4">
                          <span className="text-slate-500 flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full bg-rose-500" /> Expenses
                          </span>
                          <span className="font-semibold text-rose-600">Rs. {formatPKR(row.expenses)}</span>
                        </div>
                      )}
                      {visible.net && row.net !== null && (
                        <div className="flex justify-between gap-4 pt-1 mt-1 border-t border-slate-100">
                          <span className="text-slate-700 font-semibold flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full bg-slate-900" /> Net Surplus
                          </span>
                          <span className={`font-bold ${row.net >= 0 ? "text-slate-900" : "text-rose-600"}`}>
                            {row.net >= 0 ? "+" : ""}Rs. {formatPKR(row.net)}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                );
              }}
            />

            {visible.sla && (
              <Area
                type="monotone"
                dataKey="sla"
                stroke="#6366f1"
                strokeWidth={2.5}
                fill="url(#slaArea)"
                dot={{ r: 3.5, fill: "#6366f1", stroke: "#ffffff", strokeWidth: 2 }}
                activeDot={{ r: 5.5, fill: "#4f46e5", stroke: "#ffffff", strokeWidth: 2 }}
                connectNulls={false}
              />
            )}
            {visible.software && (
              <Area
                type="monotone"
                dataKey="software"
                stroke="#10b981"
                strokeWidth={2.5}
                fill="url(#swArea)"
                dot={{ r: 3.5, fill: "#10b981", stroke: "#ffffff", strokeWidth: 2 }}
                activeDot={{ r: 5.5, fill: "#059669", stroke: "#ffffff", strokeWidth: 2 }}
                connectNulls={false}
              />
            )}
            {visible.expenses && (
              <Line
                type="monotone"
                dataKey="expenses"
                stroke="#f43f5e"
                strokeWidth={2.25}
                dot={{ r: 3.5, fill: "#f43f5e", stroke: "#ffffff", strokeWidth: 2 }}
                activeDot={{ r: 5.5, fill: "#e11d48", stroke: "#ffffff", strokeWidth: 2 }}
                connectNulls={false}
              />
            )}
            {visible.net && (
              <Line
                type="monotone"
                dataKey="net"
                stroke="#0f172a"
                strokeWidth={2}
                strokeDasharray="5 4"
                dot={{ r: 3, fill: "#0f172a", stroke: "#ffffff", strokeWidth: 1.5 }}
                activeDot={{ r: 5, fill: "#0f172a", stroke: "#ffffff", strokeWidth: 2 }}
                connectNulls={false}
              />
            )}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
