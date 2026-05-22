"use client";

import { useMemo } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceDot,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

export interface ChartPoint {
  date: string; // YYYY-MM-DD
  close: number | null;
  volume: number | null;
}

export interface ChartEvent {
  date: string; // YYYY-MM-DD
  label: string;
  oreScore: number | null;
}

export interface StockChartProps {
  points: ChartPoint[];
  events: ChartEvent[];
  currency: string | null;
  height?: number;
}

export function StockChart({
  points,
  events,
  currency,
  height = 320,
}: StockChartProps) {
  const { data, eventMap } = useMemo(() => normalize(points, events), [
    points,
    events,
  ]);

  if (data.length === 0) {
    return (
      <div
        className="flex items-center justify-center border border-dashed border-[--color-border] rounded-xl text-neutral-500 text-sm"
        style={{ height }}
      >
        Stock data unavailable.
      </div>
    );
  }

  const minClose = Math.min(
    ...data.map((d) => (d.close != null ? d.close : Number.POSITIVE_INFINITY)),
  );
  const maxClose = Math.max(
    ...data.map((d) => (d.close != null ? d.close : Number.NEGATIVE_INFINITY)),
  );
  const yDomain = buildYDomain(minClose, maxClose);

  return (
    <div className="border border-[--color-border] rounded-xl bg-[--color-muted]/40 p-3">
      <ResponsiveContainer width="100%" height={height}>
        <AreaChart data={data} margin={{ top: 10, right: 16, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id="closeFill" x1="0" y1="0" x2="0" y2="1">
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
            tickFormatter={(v) => formatPriceCompact(Number(v))}
            stroke="#404040"
            width={56}
          />
          <Tooltip
            content={(props) => (
              <ChartTooltip
                {...props}
                currency={currency}
                eventMap={eventMap}
              />
            )}
          />
          <Area
            type="monotone"
            dataKey="close"
            stroke="#d4a017"
            strokeWidth={1.75}
            fill="url(#closeFill)"
            dot={false}
            isAnimationActive={false}
            connectNulls
          />
          {events.map((e) => {
            const point = data.find((d) => d.date === e.date);
            if (!point || point.close == null) return null;
            return (
              <ReferenceDot
                key={`${e.date}-${e.label.slice(0, 12)}`}
                x={e.date}
                y={point.close}
                r={4}
                fill="#10b981"
                stroke="#052e1f"
                strokeWidth={1}
              />
            );
          })}
        </AreaChart>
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
        Close price
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="inline-block size-2 rounded-full bg-emerald-500" />
        Drill result press release
      </span>
    </div>
  );
}

function ChartTooltip(props: {
  active?: boolean;
  label?: string | number;
  payload?: ReadonlyArray<{
    value?: number | string | readonly (number | string)[] | null;
  }>;
  currency: string | null;
  eventMap: Map<string, ChartEvent[]>;
}) {
  if (!props.active || props.label == null) return null;
  const labelStr = String(props.label);
  const rawPrice = props.payload?.[0]?.value;
  const price =
    typeof rawPrice === "number"
      ? rawPrice
      : typeof rawPrice === "string"
        ? Number(rawPrice)
        : null;
  const events = props.eventMap.get(labelStr) ?? [];
  return (
    <div className="rounded-md border border-[--color-border] bg-[--color-background] px-3 py-2 text-xs shadow-xl min-w-[180px]">
      <div className="text-neutral-500">{formatTickDate(labelStr)}</div>
      <div className="text-neutral-100 font-mono mt-0.5">
        {price != null && Number.isFinite(price)
          ? formatCurrency(price, props.currency)
          : "—"}
      </div>
      {events.length > 0 && (
        <div className="mt-2 pt-2 border-t border-[--color-border] space-y-1">
          {events.map((e, i) => (
            <div key={i} className="flex items-start gap-2">
              <span className="mt-1 inline-block size-1.5 rounded-full bg-emerald-500 shrink-0" />
              <div className="text-neutral-300 leading-snug">
                {e.label}
                {e.oreScore != null && (
                  <span className="ml-1.5 text-emerald-400 font-mono">
                    · {Math.round(e.oreScore)}
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function normalize(
  points: ChartPoint[],
  events: ChartEvent[],
): { data: ChartPoint[]; eventMap: Map<string, ChartEvent[]> } {
  const eventMap = new Map<string, ChartEvent[]>();
  for (const e of events) {
    const list = eventMap.get(e.date) ?? [];
    list.push(e);
    eventMap.set(e.date, list);
  }
  return { data: points, eventMap };
}

function buildYDomain(min: number, max: number): [number, number] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0, 1];
  if (min === max) return [min * 0.95, max * 1.05];
  const pad = (max - min) * 0.08;
  return [Math.max(0, min - pad), max + pad];
}

function formatTickDate(value: string): string {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString("en-CA", {
    month: "short",
    day: "2-digit",
    year: "2-digit",
  });
}

function formatPriceCompact(n: number): string {
  if (n >= 1000) return `$${(n / 1000).toFixed(1)}k`;
  if (n >= 1) return `$${n.toFixed(2)}`;
  return `$${n.toFixed(3)}`;
}

function formatCurrency(n: number, currency: string | null): string {
  const cur = currency ?? "CAD";
  try {
    return new Intl.NumberFormat("en-CA", {
      style: "currency",
      currency: cur,
      minimumFractionDigits: n < 1 ? 3 : 2,
      maximumFractionDigits: n < 1 ? 4 : 2,
    }).format(n);
  } catch {
    return `$${n.toFixed(2)}`;
  }
}
