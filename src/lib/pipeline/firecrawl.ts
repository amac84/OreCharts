import { Firecrawl } from "@mendable/firecrawl-js";
import { getPipelineEnv } from "@/lib/env";

let cached: Firecrawl | null = null;

export function getFirecrawl(): Firecrawl {
  if (cached) return cached;
  const env = getPipelineEnv();
  cached = new Firecrawl({ apiKey: env.firecrawlApiKey });
  return cached;
}
