import { createOpenAI } from "@ai-sdk/openai";
import { generateObject } from "ai";
import { z } from "zod";
import { getPipelineEnv } from "@/lib/env";
import type {
  ExtractedIntercept,
  ExtractedMarketingEngagement,
  ExtractionResult,
} from "@/lib/pipeline/types";

// =============================================================================
// Schema for the LLM's structured output.
// Designed to be permissive on inputs (LLMs sometimes emit string numbers)
// then strictly normalized in the post-processing step below.
// =============================================================================

const gradeUnitSchema = z.enum(["g/t", "ppm", "%", "oz/t"]);

const interceptSchema = z.object({
  hole_id: z
    .string()
    .nullable()
    .describe("The drill hole identifier, e.g. 'DDH-23-101'. Null if not stated."),
  project_name: z
    .string()
    .nullable()
    .describe("The project / property the intercept came from, if stated."),
  from_meters: z
    .number()
    .nullable()
    .describe("Start of the intercept in meters down-hole. Null if not stated."),
  to_meters: z
    .number()
    .nullable()
    .describe("End of the intercept in meters down-hole. Null if not stated."),
  width_meters: z
    .number()
    .positive()
    .describe("Reported intercept width in meters (apparent / drilled width)."),
  true_width_meters: z
    .number()
    .nullable()
    .describe("Estimated true width if explicitly given by the issuer."),
  commodity: z
    .string()
    .describe(
      "Lowercase metal name. Use one of: gold, silver, copper, zinc, lead, " +
        "nickel, uranium, platinum, palladium, cobalt, tin, tungsten, " +
        "molybdenum, lithium. For multi-metal intercepts, emit one row per metal.",
    ),
  grade: z.number().positive().describe("Numeric grade in `grade_unit`."),
  grade_unit: gradeUnitSchema,
  confidence: z
    .number()
    .min(0)
    .max(1)
    .describe(
      "Your 0-1 confidence that this row faithfully represents a real " +
        "drill intercept reported in the press release.",
    ),
});

const issuerSchema = z.object({
  name: z
    .string()
    .nullable()
    .describe("Issuing company's full legal name as stated in the release."),
  ticker: z
    .string()
    .nullable()
    .describe("Issuer's stock ticker (no exchange prefix)."),
  exchange: z
    .enum(["TSX", "TSXV", "CSE"])
    .nullable()
    .describe(
      "Exchange the issuer's ticker trades on. Use TSXV for 'TSX-V' / " +
        "'TSX Venture'. Null if not stated.",
    ),
});

// Marketing / IR engagement disclosure. See docs/decisions.md row 17:
// HARD DISCLOSURES ONLY — never a tone or "hype" judgement call.
const engagementScopeSchema = z.enum([
  "ir",
  "marketing",
  "social_media",
  "newsletter",
  "mixed",
  "other",
]);

const engagementPaymentFormSchema = z.enum([
  "cash",
  "shares",
  "options",
  "mixed",
  "other",
]);

const marketingEngagementSchema = z.object({
  firm_name: z
    .string()
    .describe("Full legal name of the firm being engaged (the counterparty)."),
  scope: engagementScopeSchema.describe(
    "Best-fit category. 'ir' = investor-relations / shareholder communications. " +
      "'marketing' = general brand / awareness / digital marketing. " +
      "'social_media' = paid social or influencer engagements. " +
      "'newsletter' = paid placement in a financial newsletter. " +
      "'mixed' = release explicitly spans multiple scopes. 'other' = anything else.",
  ),
  payment_form: engagementPaymentFormSchema.describe(
    "How the firm is being paid: cash, shares, options/warrants, or a mix.",
  ),
  total_value_cad: z
    .number()
    .nonnegative()
    .nullable()
    .describe(
      "Total contract value in CAD if stated. Convert USD at ~1.35 if the " +
        "release gives USD only. Null if not disclosed (common for share/option-only deals).",
    ),
  term_months: z
    .number()
    .int()
    .positive()
    .nullable()
    .describe("Contract length in months if stated. Null if not disclosed."),
  starts_on: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .describe(
      "Contract start date as YYYY-MM-DD. Use the release date if the " +
        "release says 'effective immediately' or similar. Null only if truly unstated.",
    ),
  ends_on: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .describe(
      "Contract end date as YYYY-MM-DD if stated. Leave null if only term_months is given " +
        "— downstream code computes it.",
    ),
  excerpt: z
    .string()
    .max(1200)
    .describe(
      "Verbatim 1-3 sentence excerpt from the release describing the engagement. " +
        "Used for human review of extraction quality.",
    ),
});

const extractionSchema = z.object({
  issuer: issuerSchema,
  has_drill_results: z
    .boolean()
    .describe(
      "True only if the press release contains NEW drill intercept results. " +
        "False for resource estimates, financings, corporate updates, etc.",
    ),
  intercepts: z
    .array(interceptSchema)
    .describe(
      "Empty when has_drill_results is false. Otherwise one row per intercept " +
        "per metal. Skip historical results that aren't new from this drill program.",
    ),
  marketing_engagement: marketingEngagementSchema
    .nullable()
    .describe(
      "Populate ONLY when the release explicitly announces engagement of a " +
        "third-party IR, marketing, awareness, social-media, or newsletter firm " +
        "(a TSXV/CSE-required disclosure). Null for all other releases including " +
        "pure drill results, corporate updates, and financings that don't hire " +
        "a promo/IR firm. NEVER populate based on promotional tone — hard " +
        "disclosures only.",
    ),
  notes: z
    .string()
    .nullable()
    .describe(
      "Short free-form note. Use to explain why has_drill_results is false " +
        "or to flag ambiguity (e.g. 'true widths not disclosed').",
    ),
});

// =============================================================================
// Prompt
// =============================================================================

const SYSTEM_PROMPT = `You are an expert mining analyst extracting drill \
intercept data from junior mining press releases.

Rules:
1. Only extract NEW drill results announced in this release. Ignore prior \
results that the release re-states for context.
2. Ignore non-drill data: resource estimates (Inferred/Indicated/Measured), \
metallurgical results, financing news, executive changes, etc.
3. For multi-metal intercepts (e.g. "10m of 1.5 g/t Au, 25 g/t Ag"), emit \
ONE row per metal with the same hole_id and width.
4. If a value is not stated, use null. Do not invent values.
5. Use lowercase commodity names exactly as listed in the schema.
6. Choose grade_unit based on the actual reported unit. Common cases:
   - g/t (gold, silver, platinum group)
   - % (copper, zinc, lead, nickel, cobalt)
   - ppm (uranium often, lithium sometimes)
   - oz/t (older gold/silver releases — assume troy oz / metric tonne)
7. Set confidence < 0.7 if the press release is ambiguous, the unit is \
inferred, or the row is composited from multiple sub-intervals.
8. If has_drill_results is false, intercepts must be an empty array.

Marketing / IR engagement disclosures (independent of drill data):
9. TSXV and CSE rules require issuers to file a news release when they engage \
a third-party firm for investor relations, marketing, stock awareness, social \
media promotion, or paid newsletter coverage. Extract these into \
\`marketing_engagement\`.
10. Typical cues: "Company engages [firm] to provide investor relations \
services", "has retained [firm] for a marketing campaign", "pursuant to a \
consulting agreement dated [date] for a term of [N] months", "in consideration \
for the services, [firm] will receive [$amount / N shares / N options]".
11. Populate marketing_engagement ONLY from explicit, factual disclosures of \
that kind. NEVER infer one from promotional tone, hype language, or the mere \
presence of glossy marketing in the release itself. If the release just \
sounds promotional but doesn't announce a firm, leave it null.
12. A release can have BOTH drill data AND a marketing engagement (rare but \
possible). Populate both fields when it does.
13. If the release mentions terminating or amending a prior engagement \
without announcing a new one, leave marketing_engagement null and note it.`;

function buildUserPrompt(args: {
  url: string;
  title: string;
  text: string;
}): string {
  return `Source URL: ${args.url}
Title: ${args.title}

--- BEGIN PRESS RELEASE ---
${args.text}
--- END PRESS RELEASE ---

Extract drill intercepts according to the schema.`;
}

// =============================================================================
// Public API
// =============================================================================

export interface ExtractInput {
  url: string;
  title: string;
  text: string;
}

export async function extractIntercepts(
  input: ExtractInput,
): Promise<ExtractionResult> {
  const env = getPipelineEnv();
  const openai = createOpenAI({ apiKey: env.openaiApiKey });

  const { object } = await generateObject({
    model: openai(env.extractorModel),
    schema: extractionSchema,
    system: SYSTEM_PROMPT,
    prompt: buildUserPrompt(input),
    temperature: 0,
  });

  const intercepts: ExtractedIntercept[] = object.has_drill_results
    ? object.intercepts.map(normalizeIntercept).filter(isPlausibleIntercept)
    : [];

  const marketingEngagement = object.marketing_engagement
    ? normalizeMarketingEngagement(object.marketing_engagement)
    : null;

  return {
    issuer: {
      name: object.issuer.name?.trim() || null,
      ticker: object.issuer.ticker?.trim().toUpperCase() || null,
      exchange: object.issuer.exchange ?? null,
    },
    hasDrillResults: object.has_drill_results && intercepts.length > 0,
    intercepts,
    marketingEngagement,
    notes: object.notes,
  };
}

function normalizeMarketingEngagement(
  raw: z.infer<typeof marketingEngagementSchema>,
): ExtractedMarketingEngagement {
  return {
    firmName: raw.firm_name.trim(),
    scope: raw.scope,
    paymentForm: raw.payment_form,
    totalValueCad: raw.total_value_cad,
    termMonths: raw.term_months,
    startsOn: raw.starts_on,
    endsOn: raw.ends_on,
    excerpt: raw.excerpt.trim(),
  };
}

function normalizeIntercept(
  raw: z.infer<typeof interceptSchema>,
): ExtractedIntercept {
  return {
    holeId: raw.hole_id?.trim() || null,
    projectName: raw.project_name?.trim() || null,
    fromMeters: raw.from_meters,
    toMeters: raw.to_meters,
    widthMeters: raw.width_meters,
    trueWidthMeters: raw.true_width_meters,
    commodity: raw.commodity.trim().toLowerCase(),
    grade: raw.grade,
    gradeUnit: raw.grade_unit,
    confidence: raw.confidence,
  };
}

// Defense-in-depth filter against LLM hallucinations: drop rows with grades
// or widths in physically implausible ranges.
function isPlausibleIntercept(i: ExtractedIntercept): boolean {
  if (i.widthMeters <= 0 || i.widthMeters > 2000) return false;
  if (i.grade <= 0) return false;

  switch (i.gradeUnit) {
    case "%":
      // Pure native metal would be 100%. Anything above ~80% is suspicious.
      return i.grade <= 80;
    case "g/t":
    case "ppm":
      // Gold above ~5000 g/t is essentially unheard of even in bonanza grades.
      return i.grade <= 50_000;
    case "oz/t":
      return i.grade <= 1500;
  }
}
