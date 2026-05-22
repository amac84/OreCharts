// Gold-equivalent (AuEq) grade conversion.
//
// All math operates on:
//   - grade in grams of contained metal per tonne of ore
//   - price in USD per gram of contained metal
//
// We convert any input grade unit and any price unit into those two anchors,
// multiply for value-per-tonne, then divide by the gold price to express the
// result as g/t Au-equivalent.
//
// Constants are exact metric/imperial conversions.

const TROY_OZ_TO_GRAMS = 31.1034768;
const LB_TO_GRAMS = 453.59237;
const TONNE_TO_GRAMS = 1_000_000;
const TONNE_TO_LBS = 2204.62262;

export type GradeUnit = "g/t" | "ppm" | "%" | "oz/t";

export type PriceUnit = "oz" | "lb" | "tonne";

export interface MetalPriceQuote {
  /** Lowercase commodity slug, e.g. "gold", "copper". */
  commodity: string;
  /** Price value, expressed in `unit`. */
  priceUsd: number;
  unit: PriceUnit;
}

export interface AuEqInputs {
  grade: number;
  gradeUnit: GradeUnit;
  commodity: string;
  /** Lookup of commodity slug -> latest spot price quote. */
  prices: Record<string, MetalPriceQuote>;
}

/** Convert a grade in any supported unit to grams of contained metal per tonne of ore. */
export function gradeToGramsPerTonne(grade: number, unit: GradeUnit): number {
  switch (unit) {
    case "g/t":
    case "ppm":
      // 1 ppm by mass = 1 g per 1,000,000 g = 1 g/t (for solid ore)
      return grade;
    case "%":
      // 1% = 10,000 g/t
      return grade * 10_000;
    case "oz/t":
      // Treat as troy oz per metric tonne (Canadian mining convention).
      return grade * TROY_OZ_TO_GRAMS;
  }
}

/** Normalize a metal price quote to USD per gram of contained metal. */
export function priceUsdPerGram(quote: MetalPriceQuote): number {
  switch (quote.unit) {
    case "oz":
      return quote.priceUsd / TROY_OZ_TO_GRAMS;
    case "lb":
      return quote.priceUsd / LB_TO_GRAMS;
    case "tonne":
      return quote.priceUsd / TONNE_TO_GRAMS;
  }
}

/**
 * Compute the gold-equivalent grade in g/t for a single intercept.
 *
 * Returns null if the commodity or gold price is missing — the caller decides
 * whether to skip the intercept or surface a warning.
 */
export function computeAuEqGramsPerTonne(inputs: AuEqInputs): number | null {
  const commodityKey = inputs.commodity.trim().toLowerCase();
  const goldQuote = inputs.prices["gold"];
  const commodityQuote = inputs.prices[commodityKey];

  if (!goldQuote || !commodityQuote) return null;
  if (goldQuote.priceUsd <= 0 || commodityQuote.priceUsd <= 0) return null;

  // Fast path: if the intercept is already gold, no conversion needed.
  if (commodityKey === "gold") {
    return gradeToGramsPerTonne(inputs.grade, inputs.gradeUnit);
  }

  const gramsPerTonne = gradeToGramsPerTonne(inputs.grade, inputs.gradeUnit);
  const valuePerTonneUsd = gramsPerTonne * priceUsdPerGram(commodityQuote);
  const goldUsdPerGram = priceUsdPerGram(goldQuote);

  return valuePerTonneUsd / goldUsdPerGram;
}

// Exposed for unit-test introspection of the per-tonne weight conversions.
export const _conversions = {
  TROY_OZ_TO_GRAMS,
  LB_TO_GRAMS,
  TONNE_TO_GRAMS,
  TONNE_TO_LBS,
};
