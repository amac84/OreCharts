// Normalize IR / marketing firm names so "ABC Capital Markets Inc." and
// "ABC capital markets" collapse into the same bucket for firm_normalized.
//
// Intentionally dumb: no ML, no fuzzy matching, no external data. The goal is
// to group trivially-different renderings of the same firm. Humans will merge
// the rest later once we can see the actual data.

const SUFFIX_PATTERN =
  /\s+(incorporated|inc\.?|ltd\.?|limited|corp\.?|corporation|llc|l\.l\.c\.?|llp|l\.l\.p\.?|co\.?|company|group|gmbh|s\.?a\.?|bv|pllc|plc|ag)\.?$/i;

export function normalizeFirmName(input: string): string {
  let s = input.trim().toLowerCase();

  // Strip trademark / copyright marks that sometimes appear.
  s = s.replace(/[®™©]/g, "");

  // Collapse whitespace.
  s = s.replace(/\s+/g, " ");

  // Strip trailing corporate suffixes, possibly repeated (e.g. "Foo Group Inc.").
  for (let i = 0; i < 3; i += 1) {
    const next = s.replace(SUFFIX_PATTERN, "").trim();
    if (next === s) break;
    s = next;
  }

  // Drop trailing punctuation that might remain after suffix stripping.
  s = s.replace(/[.,;:\-\s]+$/g, "").trim();

  return s;
}
