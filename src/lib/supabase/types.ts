// Placeholder Database type. Replace with output of:
//   npx supabase gen types typescript --project-id <ref> > src/lib/supabase/types.ts
// after the project is linked in Phase 1 deployment.
//
// Until we generate real types we use a permissive stub. Each table maps to
// a Row/Insert/Update triplet of `Record<string, unknown>` so the Supabase
// client's chained query builder infers compatible types for .insert() /
// .update() / .upsert() calls.

type LooseRow = Record<string, unknown>;

interface LooseTable {
  Row: LooseRow;
  Insert: LooseRow;
  Update: LooseRow;
  Relationships: [];
}

export type Database = {
  public: {
    Tables: Record<string, LooseTable>;
    Views: Record<string, { Row: LooseRow; Relationships: [] }>;
    Functions: Record<string, never>;
    Enums: {
      exchange_code: "TSX" | "TSXV" | "CSE";
      release_parse_status:
        | "pending"
        | "scraped"
        | "parsed"
        | "no_intercepts"
        | "needs_review"
        | "failed";
    };
    CompositeTypes: Record<string, never>;
  };
};
