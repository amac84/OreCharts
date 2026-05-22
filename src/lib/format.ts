// Display helpers for the leaderboard UI.
// Pure functions, no React. Server- and client-safe.

import type { GradeUnit } from "@/lib/au-eq";

const COMMODITY_SYMBOLS: Record<string, string> = {
  gold: "Au",
  silver: "Ag",
  copper: "Cu",
  zinc: "Zn",
  lead: "Pb",
  nickel: "Ni",
  uranium: "U",
  platinum: "Pt",
  palladium: "Pd",
  cobalt: "Co",
  tin: "Sn",
  tungsten: "W",
  molybdenum: "Mo",
  lithium: "Li",
};

export function commoditySymbol(commodity: string): string {
  return COMMODITY_SYMBOLS[commodity.toLowerCase()] ?? commodity.toUpperCase();
}

export function commodityLabel(commodity: string): string {
  return commodity.charAt(0).toUpperCase() + commodity.slice(1).toLowerCase();
}

export function formatExchange(code: "TSX" | "TSXV" | "CSE"): string {
  return code === "TSXV" ? "TSX-V" : code;
}

export function formatTickerWithExchange(
  ticker: string,
  exchange: "TSX" | "TSXV" | "CSE",
): string {
  return `${formatExchange(exchange)}:${ticker}`;
}

export function formatGrade(grade: number, unit: GradeUnit): string {
  const formatter = new Intl.NumberFormat("en-CA", {
    minimumFractionDigits: unit === "%" ? 2 : 1,
    maximumFractionDigits: unit === "%" ? 2 : 2,
  });
  return `${formatter.format(grade)} ${unit}`;
}

export function formatWidth(widthMeters: number): string {
  const formatter = new Intl.NumberFormat("en-CA", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  return `${formatter.format(widthMeters)} m`;
}

export interface InterceptSummaryParts {
  grade: number;
  gradeUnit: GradeUnit;
  commodity: string;
  widthMeters: number;
  fromMeters?: number | null;
  toMeters?: number | null;
}

export function formatInterceptSummary(parts: InterceptSummaryParts): string {
  const grade = formatGrade(parts.grade, parts.gradeUnit);
  const symbol = commoditySymbol(parts.commodity);
  const width = formatWidth(parts.widthMeters);
  const depth =
    parts.fromMeters != null && parts.toMeters != null
      ? ` from ${formatNumber(parts.fromMeters)}–${formatNumber(parts.toMeters)} m`
      : "";
  return `${grade} ${symbol} over ${width}${depth}`;
}

export function formatAuEq(auEq: number | null): string {
  if (auEq == null) return "—";
  const formatter = new Intl.NumberFormat("en-CA", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${formatter.format(auEq)} g/t`;
}

export function formatScore(score: number | null): string {
  if (score == null) return "—";
  return Math.round(score).toString();
}

export function formatMarketCap(cad: number | null): string {
  if (cad == null) return "—";
  if (cad >= 1_000_000_000) {
    return `$${(cad / 1_000_000_000).toFixed(2)}B`;
  }
  if (cad >= 1_000_000) {
    return `$${(cad / 1_000_000).toFixed(0)}M`;
  }
  return `$${(cad / 1_000).toFixed(0)}K`;
}

export function formatNumber(value: number, fractionDigits = 1): string {
  return new Intl.NumberFormat("en-CA", {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(value);
}

// Lightweight "time ago" formatter without a runtime dep.
const TIME_AGO_UNITS: Array<[Intl.RelativeTimeFormatUnit, number]> = [
  ["year", 60 * 60 * 24 * 365],
  ["month", 60 * 60 * 24 * 30],
  ["week", 60 * 60 * 24 * 7],
  ["day", 60 * 60 * 24],
  ["hour", 60 * 60],
  ["minute", 60],
];

export function formatTimeAgo(input: string | Date, now: Date = new Date()): string {
  const then = typeof input === "string" ? new Date(input) : input;
  const diffSeconds = Math.round((then.getTime() - now.getTime()) / 1000);
  const absSeconds = Math.abs(diffSeconds);

  if (absSeconds < 45) return "just now";

  const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  for (const [unit, seconds] of TIME_AGO_UNITS) {
    if (absSeconds >= seconds || unit === "minute") {
      const value = Math.round(diffSeconds / seconds);
      return rtf.format(value, unit);
    }
  }
  return rtf.format(diffSeconds, "second");
}

export function scoreTier(score: number): "high" | "mid" | "low" {
  if (score >= 75) return "high";
  if (score >= 50) return "mid";
  return "low";
}

export function formatCad(n: number, fractionDigits = 0): string {
  return new Intl.NumberFormat("en-CA", {
    style: "currency",
    currency: "CAD",
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(n);
}

export function formatPct(pct: number | null, fractionDigits = 1): string {
  if (pct == null || !Number.isFinite(pct)) return "—";
  const value = pct * 100;
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(fractionDigits)}%`;
}

export function formatSharePrice(n: number | null): string {
  if (n == null || !Number.isFinite(n)) return "—";
  if (n >= 10) return `$${n.toFixed(2)}`;
  if (n >= 1) return `$${n.toFixed(2)}`;
  return `$${n.toFixed(3)}`;
}
