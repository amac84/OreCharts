import type { SupabaseClient } from "@supabase/supabase-js";
import {
  computeAuEqGramsPerTonne,
  type MetalPriceQuote,
  type PriceUnit,
} from "@/lib/au-eq";
import { gradeMeters, oreScore, type OreScoreBreakdown } from "@/lib/ore-score";
import type { ExtractedIntercept } from "@/lib/pipeline/types";

export interface ScoredIntercept extends ExtractedIntercept {
  auEqGramsPerTonne: number | null;
  gradeXWidth: number;
  oreScore: number | null;
  oreScoreBreakdown: OreScoreBreakdown | null;
}

export type MetalPriceMap = Record<string, MetalPriceQuote>;

export async function loadMetalPrices(
  client: SupabaseClient,
): Promise<MetalPriceMap> {
  const { data, error } = await client
    .from("metal_prices")
    .select("commodity, price_usd, unit");
  if (error) throw error;

  const map: MetalPriceMap = {};
  for (const row of data ?? []) {
    const commodity = String(row.commodity).toLowerCase();
    map[commodity] = {
      commodity,
      priceUsd: Number(row.price_usd),
      unit: String(row.unit) as PriceUnit,
    };
  }
  return map;
}

export interface ScoreContext {
  prices: MetalPriceMap;
  /** Latest known market cap (CAD) for the issuing company. */
  marketCapCad: number | null;
}

export function scoreIntercepts(
  intercepts: ExtractedIntercept[],
  ctx: ScoreContext,
): ScoredIntercept[] {
  return intercepts.map((i) => {
    const auEq = computeAuEqGramsPerTonne({
      grade: i.grade,
      gradeUnit: i.gradeUnit,
      commodity: i.commodity,
      prices: ctx.prices,
    });

    if (auEq === null) {
      return {
        ...i,
        auEqGramsPerTonne: null,
        gradeXWidth: i.grade * i.widthMeters,
        oreScore: null,
        oreScoreBreakdown: null,
      };
    }

    const gxw = gradeMeters(auEq, i.widthMeters);
    const breakdown = oreScore({
      auEqGramMeters: gxw,
      marketCapCad: ctx.marketCapCad,
    });

    return {
      ...i,
      auEqGramsPerTonne: auEq,
      gradeXWidth: gxw,
      oreScore: breakdown.score,
      oreScoreBreakdown: breakdown,
    };
  });
}
