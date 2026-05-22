import type { SupabaseClient } from "@supabase/supabase-js";
import { parseFundRules, type FundRules } from "@/lib/funds/rules";

// Shared helpers used by both the entry and exit engines.

export interface FundRow {
  id: string;
  slug: string;
  name: string;
  starting_nav_cad: number;
  inception_date: string;
  is_active: boolean;
}

export interface FundRulesRow {
  fund: FundRow;
  version: number;
  rules: FundRules;
}

export async function getActiveFunds(
  client: SupabaseClient,
): Promise<FundRow[]> {
  const { data, error } = await client
    .from("funds")
    .select("id, slug, name, starting_nav_cad, inception_date, is_active")
    .eq("is_active", true)
    .order("slug", { ascending: true });
  if (error) throw error;
  return (data ?? []).map((r) => ({
    ...(r as Record<string, unknown>),
    starting_nav_cad: Number((r as { starting_nav_cad: unknown }).starting_nav_cad),
  })) as FundRow[];
}

export async function getCurrentRulesForFund(
  client: SupabaseClient,
  fund: FundRow,
): Promise<FundRulesRow> {
  const { data, error } = await client
    .from("fund_rules")
    .select("version, rules_json")
    .eq("fund_id", fund.id)
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  if (!data) {
    throw new Error(`No fund_rules row found for fund ${fund.slug}`);
  }
  const row = data as { version: number; rules_json: unknown };
  return {
    fund,
    version: row.version,
    rules: parseFundRules(row.rules_json),
  };
}

export async function loadAllFundsWithRules(
  client: SupabaseClient,
): Promise<FundRulesRow[]> {
  const funds = await getActiveFunds(client);
  const result: FundRulesRow[] = [];
  for (const f of funds) {
    result.push(await getCurrentRulesForFund(client, f));
  }
  return result;
}

export function isoDate(d: Date = new Date()): string {
  return d.toISOString().slice(0, 10);
}

export function daysBetween(a: string, b: string): number {
  const ms =
    new Date(`${a}T00:00:00Z`).getTime() -
    new Date(`${b}T00:00:00Z`).getTime();
  return Math.round(ms / (24 * 60 * 60 * 1000));
}
