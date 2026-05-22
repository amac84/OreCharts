export function Footer() {
  return (
    <footer className="border-t border-[--color-border] mt-16">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 text-xs text-neutral-500 space-y-3">
        <p className="leading-relaxed">
          OreCharts aggregates publicly disclosed drill results from Canadian
          junior mining issuers. Source data is parsed from issuer press
          releases distributed via the major news wires and filed on SEDAR+.
          AuEq grades use current spot metal prices and assume 100% recovery —
          they are an apples-to-apples comparison aid, not an economic
          assessment.
        </p>
        <p className="leading-relaxed">
          Nothing on this site is investment advice. Drill results are
          inherently volatile and selective; do your own due diligence and read
          the underlying technical disclosures before acting on anything you
          see here.
        </p>
        <div className="flex justify-between items-center pt-3 border-t border-[--color-border]">
          <span>© {new Date().getFullYear()} OreCharts</span>
          <span className="text-neutral-700">v0.1 · Phase 3</span>
        </div>
      </div>
    </footer>
  );
}
