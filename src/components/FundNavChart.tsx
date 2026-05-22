"use client";

import { useMemo } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  ComposedChart,
} from "recharts";

export interface FundNavPoint {
  date: string;
  nav: number;
  gdxj: number | null;
  xau: number | null;
}

export interface FundNavChartProps {
  points: FundNavPoint[];
  startingNav: number;
  height?: number;
}

// NAV chart with optional rebased benchmarks. Benchmark levels are
// normalized to the fund's starting NAV on the first day we have both a
// fund snapshot AND a benchmark value, so the three lines start at the
// same point and the visual comparison is apples-to-apples.
export function FundNavChart({ points, startingNav, height = 280 }: FundNavChartProps) {
  const data = useMemo(() => rebase(points, startingNav), [points, startingNav]);

  if (data.length === 0) {
    return (
      <div
        className="flex items-center justify-center border border-dashed border-[--color-border] rounded-xl text-neutral-500 text-sm"
        style={{ height }}
      >
        NAV history will appear once the first daily snapshot runs.
      </div>
    );
  }

  const values = data.flatMap((d) => [d.nav, d.gdxj, d.xau].filter((v): v is number => v != null));
  const min = Math.min(...values);
  const max = Math.max(...values);
  const pad = (max - min) * 0.08;
  const yDomain: [number, number] = [Math.max(0, min - pad), max + pad];

  return (
    <div className="border border-[--color-border] rounded-xl bg-[--color-muted]/40 p-3">
      <ResponsiveContainer width="100%" height={height}>
        <ComposedChart data={data} margin={{ top: 10, right: 16, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id="navFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#d4a017" stopOpacity={0.35} />
              <stop offset="100%" stopColor="#d4a017" stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="2 4" stroke="#262626" vertical={false} />
          <XAxis
            dataKey="date"
            tick={{ fontSize: 11, fill: "#737373" }}
            tickFormatter={formatTickDate}
            minTickGap={40}
            stroke="#404040"
          />
          <YAxis
            domain={yDomain}
            tick={{ fontSize: 11, fill: "#737373" }}
            tickFormatter={(v) => formatCompactCad(Number(v))}
            stroke="#404040"
            width={72}
          />
          <Tooltip content={(props) => renderTooltip(props)} />
          <Area
            type="monotone"
            dataKey="nav"
            stroke="#d4a017"
            strokeWidth={1.75}
            fill="url(#navFill)"
            isAnimationActive={false}
          />
          <Line
            type="monotone"
            dataKey="gdxj"
            stroke="#60a5fa"
            strokeDasharray="4 3"
            strokeWidth={1.25}
            dot={false}
            isAnimationActive={false}
            connectNulls
          />
          <Line
            type="monotone"
            dataKey="xau"
            stroke="#a78bfa"
            strokeDasharray="4 3"
            strokeWidth={1.25}
            dot={false}
            isAnimationActive={false}
            connectNulls
          />
        </ComposedChart>
      </ResponsiveContainer>
      <Legend />
    </div>
  );
}

function Legend() {
  return (
    <div className="flex flex-wrap items-center gap-4 mt-2 px-1 text-[11px] text-neutral-500">
      <span className="inline-flex items-center gap-1.5">
        <span className="inline-block w-3 h-0.5 bg-[--color-accent]" />
        Fund NAV
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="inline-block w-3 h-0.5 bg-blue-400 opacity-70" />
        GDXJ (rebased)
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="inline-block w-3 h-0.5 bg-purple-400 opacity-70" />
        XAU (rebased)
      </span>
    </div>
  );
}

interface MinimalTooltipProps {
  active?: boolean;
  label?: string | number;
  payload?: ReadonlyArray<{ dataKey?: unknown; value?: unknown }>;
}

function renderTooltip(rawProps: unknown) {
  const props = rawProps as MinimalTooltipProps;
  if (!props.active || props.label == null) return null;
  const map = new Map<string, number>();
  for (const p of props.payload ?? []) {
    const key = typeof p.dataKey === "string" ? p.dataKey : null;
    const v =
      typeof p.value === "number" ? p.value : Number(p.value ?? NaN);
    if (key && Number.isFinite(v)) map.set(key, v);
  }
  const nav = map.get("nav");
  const gdxj = map.get("gdxj");
  const xau = map.get("xau");
  return (
    <div className="rounded-md border border-[--color-border] bg-[--color-background] px-3 py-2 text-xs shadow-xl min-w-[200px]">
      <div className="text-neutral-500">{formatTickDate(String(props.label))}</div>
      {nav != null && (
        <div className="mt-1 flex justify-between gap-3 font-mono">
          <span className="text-neutral-400">NAV</span>
          <span className="text-neutral-100">{formatCad(nav)}</span>
        </div>
      )}
      {gdxj != null && (
        <div className="flex justify-between gap-3 font-mono text-blue-300">
          <span>GDXJ</span>
          <span>{formatCad(gdxj)}</span>
        </div>
      )}
      {xau != null && (
        <div className="flex justify-between gap-3 font-mono text-purple-300">
          <span>XAU</span>
          <span>{formatCad(xau)}</span>
        </div>
      )}
    </div>
  );
}

function rebase(points: FundNavPoint[], startingNav: number): FundNavPoint[] {
  if (points.length === 0) return [];

  let gdxjAnchor: number | null = null;
  let xauAnchor: number | null = null;
  const out: FundNavPoint[] = [];
  for (const p of points) {
    if (gdxjAnchor == null && p.gdxj != null) gdxjAnchor = p.gdxj;
    if (xauAnchor == null && p.xau != null) xauAnchor = p.xau;
    out.push({
      date: p.date,
      nav: p.nav,
      gdxj:
        p.gdxj != null && gdxjAnchor != null
          ? (p.gdxj / gdxjAnchor) * startingNav
          : null,
      xau:
        p.xau != null && xauAnchor != null
          ? (p.xau / xauAnchor) * startingNav
          : null,
    });
  }
  return out;
}

function formatTickDate(value: string): string {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString("en-CA", {
    month: "short",
    day: "2-digit",
  });
}

function formatCompactCad(n: number): string {
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(1)}k`;
  return `$${n.toFixed(0)}`;
}

function formatCad(n: number): string {
  return new Intl.NumberFormat("en-CA", {
    style: "currency",
    currency: "CAD",
    maximumFractionDigits: 0,
  }).format(n);
}
