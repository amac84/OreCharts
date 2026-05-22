// Fund rule schema + pure predicates.
//
// The entry/exit engines resolve a FundRules struct (parsed from the
// fund_rules.rules_json column) and hand it to the predicates below. All
// business logic lives here so the engines remain thin DB wrappers and the
// rules are trivially unit-testable against synthetic scenarios.

import { z } from "zod";

// -----------------------------------------------------------------------------
// Rule identifiers
// -----------------------------------------------------------------------------

export const ENTRY_RULE_ID = "entry_v1" as const;

export const EXIT_RULE_IDS = [
  "time_stop_90",
  "loss_stop_40",
  "trailing_stop_30",
  "tier_3",
  "tier_2",
  "tier_1",
  "no_catalyst",
] as const;

export type ExitRuleId = (typeof EXIT_RULE_IDS)[number];

// -----------------------------------------------------------------------------
// Zod schema for rules_json
// -----------------------------------------------------------------------------

const entrySchema = z.object({
  ore_score_min: z.number(),
  confidence_min: z.number(),
  require_not_review: z.boolean(),
  commodity_whitelist: z.array(z.string()).nullable(),
  max_market_cap_cad: z.number().positive(),
  exclude_promoted: z.boolean(),
  require_recent_trade_days: z.number().int().nonnegative(),
  max_open_positions: z.number().int().positive(),
  reentry_cooldown_days: z.number().int().nonnegative(),
  position_size_cad: z.number().positive(),
});

const timeExitSchema = z.object({
  id: z.literal("time_stop_90"),
  type: z.literal("time"),
  days: z.number().int().positive(),
  fraction: z.number().positive().max(1),
  execute_at: z.enum(["close", "next_open"]),
});

const lossExitSchema = z.object({
  id: z.literal("loss_stop_40"),
  type: z.literal("loss"),
  drawdown: z.number().positive().max(1),
  fraction: z.number().positive().max(1),
  execute_at: z.enum(["close", "next_open"]),
});

const trailingExitSchema = z.object({
  id: z.literal("trailing_stop_30"),
  type: z.literal("trailing"),
  peak_drawdown: z.number().positive().max(1),
  requires_tier: z.string(),
  fraction: z.number().positive().max(1),
  execute_at: z.enum(["close", "next_open"]),
});

const gainExitSchema = z.object({
  id: z.enum(["tier_1", "tier_2", "tier_3"]),
  type: z.literal("gain"),
  multiple: z.number().positive(),
  fraction: z.number().positive().max(1),
  execute_at: z.enum(["close", "next_open"]),
});

const noCatalystExitSchema = z.object({
  id: z.literal("no_catalyst"),
  type: z.literal("no_catalyst"),
  min_hold_days: z.number().int().positive(),
  peak_drawdown: z.number().positive().max(1),
  ore_score_threshold: z.number(),
  lookback_days: z.number().int().positive(),
  fraction: z.number().positive().max(1),
  execute_at: z.enum(["close", "next_open"]),
});

const exitSchema = z.discriminatedUnion("type", [
  timeExitSchema,
  lossExitSchema,
  trailingExitSchema,
  gainExitSchema,
  noCatalystExitSchema,
]);

export const fundRulesSchema = z.object({
  entry: entrySchema,
  exits: z.array(exitSchema),
});

export type EntryRules = z.infer<typeof entrySchema>;
export type ExitRule = z.infer<typeof exitSchema>;
export type GainExitRule = z.infer<typeof gainExitSchema>;
export type TimeExitRule = z.infer<typeof timeExitSchema>;
export type LossExitRule = z.infer<typeof lossExitSchema>;
export type TrailingExitRule = z.infer<typeof trailingExitSchema>;
export type NoCatalystExitRule = z.infer<typeof noCatalystExitSchema>;
export type FundRules = z.infer<typeof fundRulesSchema>;

export function parseFundRules(raw: unknown): FundRules {
  return fundRulesSchema.parse(raw);
}

// -----------------------------------------------------------------------------
// Entry predicate
// -----------------------------------------------------------------------------

export interface EntryCandidate {
  drillInterceptId: string;
  oreScore: number;
  confidence: number;
  needsReview: boolean;
  commodity: string;
  companyId: string;
  marketCapCad: number | null;
  underActivePromotion: boolean;
  hasRecentTrade: boolean;
  openPositionsCount: number;
  daysSinceLastBuyForCompany: number | null;
}

export type EntryReject =
  | "ore_score_below_min"
  | "confidence_below_min"
  | "needs_review"
  | "commodity_not_whitelisted"
  | "market_cap_above_max"
  | "market_cap_unknown"
  | "under_active_promotion"
  | "no_recent_trade"
  | "max_open_positions"
  | "reentry_cooldown";

export type EntryDecision =
  | { accept: true }
  | { accept: false; reason: EntryReject };

export function evaluateEntry(
  rules: EntryRules,
  c: EntryCandidate,
): EntryDecision {
  if (c.oreScore < rules.ore_score_min) {
    return { accept: false, reason: "ore_score_below_min" };
  }
  if (c.confidence < rules.confidence_min) {
    return { accept: false, reason: "confidence_below_min" };
  }
  if (rules.require_not_review && c.needsReview) {
    return { accept: false, reason: "needs_review" };
  }
  if (
    rules.commodity_whitelist !== null &&
    !rules.commodity_whitelist.includes(c.commodity.toLowerCase())
  ) {
    return { accept: false, reason: "commodity_not_whitelisted" };
  }
  if (c.marketCapCad == null) {
    return { accept: false, reason: "market_cap_unknown" };
  }
  if (c.marketCapCad > rules.max_market_cap_cad) {
    return { accept: false, reason: "market_cap_above_max" };
  }
  if (rules.exclude_promoted && c.underActivePromotion) {
    return { accept: false, reason: "under_active_promotion" };
  }
  if (rules.require_recent_trade_days > 0 && !c.hasRecentTrade) {
    return { accept: false, reason: "no_recent_trade" };
  }
  if (c.openPositionsCount >= rules.max_open_positions) {
    return { accept: false, reason: "max_open_positions" };
  }
  if (
    c.daysSinceLastBuyForCompany != null &&
    c.daysSinceLastBuyForCompany < rules.reentry_cooldown_days
  ) {
    return { accept: false, reason: "reentry_cooldown" };
  }
  return { accept: true };
}

// -----------------------------------------------------------------------------
// Exit predicate
// -----------------------------------------------------------------------------

export interface PositionState {
  entryPrice: number;
  currentPrice: number;
  peakPriceSinceEntry: number;
  holdingDays: number;
  sharesRemaining: number;
  originalShares: number;
  tiersTaken: string[];
  daysSinceLastOreScoreAbove: number | null;
  oreScoreThresholdForCatalyst: number;
}

export interface ExitFire {
  ruleId: ExitRuleId;
  fraction: number;
  executeAt: "close" | "next_open";
  sharesToSell: number;
}

export function evaluateExits(
  rules: ExitRule[],
  p: PositionState,
): ExitFire | null {
  for (const rule of rules) {
    const fire = evaluateSingleExit(rule, p);
    if (fire) return fire;
  }
  return null;
}

function evaluateSingleExit(rule: ExitRule, p: PositionState): ExitFire | null {
  switch (rule.type) {
    case "time": {
      if (p.holdingDays >= rule.days) {
        return mkFire(rule.id, rule.fraction, rule.execute_at, p);
      }
      return null;
    }
    case "loss": {
      if (p.currentPrice <= p.entryPrice * (1 - rule.drawdown)) {
        return mkFire(rule.id, rule.fraction, rule.execute_at, p);
      }
      return null;
    }
    case "trailing": {
      if (!p.tiersTaken.includes(rule.requires_tier)) return null;
      if (p.currentPrice <= p.peakPriceSinceEntry * (1 - rule.peak_drawdown)) {
        return mkFire(rule.id, rule.fraction, rule.execute_at, p);
      }
      return null;
    }
    case "gain": {
      if (p.tiersTaken.includes(rule.id)) return null;
      if (p.currentPrice >= p.entryPrice * rule.multiple) {
        return mkFire(rule.id, rule.fraction, rule.execute_at, p);
      }
      return null;
    }
    case "no_catalyst": {
      if (p.holdingDays < rule.min_hold_days) return null;
      if (p.currentPrice > p.peakPriceSinceEntry * (1 - rule.peak_drawdown)) {
        return null;
      }
      const hasRecentCatalyst =
        p.daysSinceLastOreScoreAbove != null &&
        p.daysSinceLastOreScoreAbove < rule.lookback_days;
      if (hasRecentCatalyst) return null;
      return mkFire(rule.id, rule.fraction, rule.execute_at, p);
    }
  }
}

function mkFire(
  id: ExitRuleId,
  fraction: number,
  executeAt: "close" | "next_open",
  p: PositionState,
): ExitFire {
  // Tier fractions are defined against the ORIGINAL share count so that
  // tier_1, tier_2, tier_3 each sell a fixed 25% of the opening position
  // rather than 25% of whatever's left after earlier tiers.
  const fromOriginal = fraction < 1;
  const sharesRaw = fromOriginal
    ? p.originalShares * fraction
    : p.sharesRemaining;
  const sharesToSell = Math.min(sharesRaw, p.sharesRemaining);
  return {
    ruleId: id,
    fraction,
    executeAt,
    sharesToSell,
  };
}
