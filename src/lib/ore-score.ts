// OreScore — composite "this drill result matters" score.
//
// Multiplicative model with three independent factors:
//
//   1. quality     — log-scaled grade-x-width in AuEq gram-meters.
//                    A 100 gram-meter intercept (~10 g/t over 10m) ≈ 50.
//                    A 1,000 gram-meter intercept ≈ 75.
//                    A 10,000 gram-meter intercept ≈ 100.
//
//   2. capFactor   — small caps move more on the same news. Pivots around
//                    $100M CAD market cap (factor = 1.0). Capped at 0.5–1.5.
//
//   3. priceAction — placeholder factor of 1.0 in Phase 2. Phase 4 plugs in
//                    relative strength vs sector / pre-news price drift so
//                    that a stock that hasn't already moved scores higher.
//
// Final OreScore is rounded to 2 dp and clamped 0–150.

const PIVOT_MARKET_CAP_CAD = 100_000_000;
const CAP_FACTOR_FLOOR = 0.5;
const CAP_FACTOR_CEILING = 1.5;
const SCORE_FLOOR = 0;
const SCORE_CEILING = 150;

export interface OreScoreInputs {
  /** AuEq grade (g/t) × intercept width (m). */
  auEqGramMeters: number;
  /** Latest known company market cap in CAD; null treated as the pivot value. */
  marketCapCad: number | null;
  /** Phase-4 hook. Default 1.0 means neutral (no price-action signal yet). */
  priceActionFactor?: number;
}

export interface OreScoreBreakdown {
  score: number;
  quality: number;
  capFactor: number;
  priceActionFactor: number;
}

export function gradeMeters(auEqGramsPerTonne: number, widthMeters: number): number {
  if (auEqGramsPerTonne <= 0 || widthMeters <= 0) return 0;
  return auEqGramsPerTonne * widthMeters;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function oreScore(inputs: OreScoreInputs): OreScoreBreakdown {
  const { auEqGramMeters, marketCapCad, priceActionFactor = 1 } = inputs;

  const quality = auEqGramMeters > 0
    ? Math.log10(Math.max(auEqGramMeters, 1)) * 25
    : 0;

  const cap = Math.max(marketCapCad ?? PIVOT_MARKET_CAP_CAD, 5_000_000);
  const rawCapFactor = 1 + Math.log10(PIVOT_MARKET_CAP_CAD / cap) * 0.3;
  const capFactor = clamp(rawCapFactor, CAP_FACTOR_FLOOR, CAP_FACTOR_CEILING);

  const rawScore = quality * capFactor * priceActionFactor;
  const score = clamp(Math.round(rawScore * 100) / 100, SCORE_FLOOR, SCORE_CEILING);

  return { score, quality, capFactor, priceActionFactor };
}
