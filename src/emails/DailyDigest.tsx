import type { LeaderboardRow } from "@/lib/leaderboard";
import {
  formatAuEq,
  formatExchange,
  formatInterceptSummary,
} from "@/lib/format";

// Inline-styled React component rendered to HTML by @react-email/render.
// Email clients are notoriously bad at CSS so every rule is inline and every
// layout uses tables. No Tailwind, no CSS variables, no media queries.

const COLORS = {
  bg: "#0a0a0a",
  surface: "#141414",
  border: "#262626",
  text: "#ededed",
  textDim: "#a3a3a3",
  textMuted: "#737373",
  accent: "#d4a017",
  scoreHigh: "#10b981",
  scoreMid: "#f59e0b",
  scoreLow: "#737373",
} as const;

const FONT_STACK =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";
const MONO_STACK =
  "ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace";

export interface DailyDigestProps {
  siteUrl: string;
  preheader: string;
  companyCount: number;
  rows: LeaderboardRow[];
  unsubscribeUrl: string;
  settingsUrl: string;
}

export function DailyDigest(props: DailyDigestProps) {
  const top = props.rows[0];

  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width" />
        <title>OreCharts daily digest</title>
      </head>
      <body
        style={{
          margin: 0,
          padding: 0,
          backgroundColor: COLORS.bg,
          fontFamily: FONT_STACK,
          color: COLORS.text,
          WebkitFontSmoothing: "antialiased",
        }}
      >
        {/* Hidden preheader pulled into inbox previews */}
        <span
          style={{
            display: "none",
            fontSize: 1,
            color: COLORS.bg,
            lineHeight: 1,
            maxHeight: 0,
            maxWidth: 0,
            opacity: 0,
            overflow: "hidden",
          }}
        >
          {props.preheader}
        </span>

        <table
          role="presentation"
          width="100%"
          cellPadding={0}
          cellSpacing={0}
          style={{ backgroundColor: COLORS.bg, padding: "24px 0" }}
        >
          <tbody>
            <tr>
              <td align="center">
                <table
                  role="presentation"
                  width="600"
                  cellPadding={0}
                  cellSpacing={0}
                  style={{ width: 600, maxWidth: "100%" }}
                >
                  <tbody>
                    <Brand siteUrl={props.siteUrl} />

                    <tr>
                      <td style={{ padding: "8px 0 16px" }}>
                        <h1
                          style={{
                            margin: 0,
                            fontSize: 20,
                            fontWeight: 600,
                            letterSpacing: "-0.01em",
                            color: COLORS.text,
                          }}
                        >
                          Drill results from your watchlist
                        </h1>
                        <p
                          style={{
                            margin: "6px 0 0",
                            fontSize: 13,
                            color: COLORS.textDim,
                            lineHeight: 1.5,
                          }}
                        >
                          {props.rows.length}{" "}
                          {props.rows.length === 1 ? "release" : "releases"}{" "}
                          from {props.companyCount}{" "}
                          {props.companyCount === 1 ? "company" : "companies"}{" "}
                          you&apos;re following. Ranked by OreScore.
                        </p>
                      </td>
                    </tr>

                    {top && (
                      <tr>
                        <td style={{ padding: "8px 0" }}>
                          <TopHit row={top} siteUrl={props.siteUrl} />
                        </td>
                      </tr>
                    )}

                    {props.rows.length > 1 && (
                      <tr>
                        <td style={{ padding: "16px 0 0" }}>
                          <h2
                            style={{
                              margin: "0 0 8px",
                              fontSize: 11,
                              textTransform: "uppercase",
                              letterSpacing: "0.08em",
                              color: COLORS.textMuted,
                              fontWeight: 600,
                            }}
                          >
                            Other results
                          </h2>
                          <RowList rows={props.rows.slice(1)} siteUrl={props.siteUrl} />
                        </td>
                      </tr>
                    )}

                    <tr>
                      <td style={{ padding: "32px 0 0" }}>
                        <Footer
                          unsubscribeUrl={props.unsubscribeUrl}
                          settingsUrl={props.settingsUrl}
                        />
                      </td>
                    </tr>
                  </tbody>
                </table>
              </td>
            </tr>
          </tbody>
        </table>
      </body>
    </html>
  );
}

function Brand({ siteUrl }: { siteUrl: string }) {
  return (
    <tr>
      <td style={{ padding: "0 0 20px", borderBottom: `1px solid ${COLORS.border}` }}>
        <a
          href={siteUrl}
          style={{
            textDecoration: "none",
            color: COLORS.text,
            fontSize: 14,
            fontWeight: 600,
            letterSpacing: "-0.01em",
          }}
        >
          Ore<span style={{ color: COLORS.accent }}>Charts</span>
        </a>
      </td>
    </tr>
  );
}

function TopHit({
  row,
  siteUrl,
}: {
  row: LeaderboardRow;
  siteUrl: string;
}) {
  const companyUrl = `${siteUrl}/company/${row.company_exchange.toLowerCase()}/${row.company_ticker}`;
  const interceptText = formatInterceptSummary({
    grade: row.grade,
    gradeUnit: row.grade_unit,
    commodity: row.commodity,
    widthMeters: row.width_m,
    fromMeters: row.from_m,
    toMeters: row.to_m,
  });

  return (
    <table
      role="presentation"
      width="100%"
      cellPadding={0}
      cellSpacing={0}
      style={{
        border: `1px solid ${COLORS.border}`,
        borderLeft: `3px solid ${COLORS.accent}`,
        borderRadius: 8,
        backgroundColor: COLORS.surface,
      }}
    >
      <tbody>
        <tr>
          <td style={{ padding: "14px 16px" }}>
            <div
              style={{
                fontSize: 10,
                textTransform: "uppercase",
                letterSpacing: "0.1em",
                color: COLORS.accent,
                fontWeight: 600,
              }}
            >
              Top hit · Score {Math.round(row.ore_score)}
            </div>
            <a
              href={companyUrl}
              style={{
                display: "block",
                color: COLORS.text,
                fontSize: 16,
                fontWeight: 600,
                textDecoration: "none",
                marginTop: 4,
              }}
            >
              {row.company_name}{" "}
              <span
                style={{
                  fontFamily: MONO_STACK,
                  fontSize: 13,
                  color: COLORS.textDim,
                  fontWeight: 400,
                }}
              >
                {formatExchange(row.company_exchange)}:{row.company_ticker}
              </span>
            </a>
            <div
              style={{
                fontFamily: MONO_STACK,
                fontSize: 14,
                color: COLORS.text,
                marginTop: 8,
                lineHeight: 1.5,
              }}
            >
              {interceptText}
            </div>
            <div
              style={{
                fontSize: 12,
                color: COLORS.textMuted,
                marginTop: 4,
              }}
            >
              AuEq {formatAuEq(row.au_eq_g_t)}
              {row.hole_id ? ` · ${row.hole_id}` : ""}
              {row.project_name ? ` · ${row.project_name}` : ""}
            </div>
            <div style={{ marginTop: 14 }}>
              <a
                href={row.release_url}
                style={{
                  display: "inline-block",
                  padding: "8px 14px",
                  backgroundColor: COLORS.accent,
                  color: "#000",
                  textDecoration: "none",
                  borderRadius: 6,
                  fontSize: 12,
                  fontWeight: 600,
                }}
              >
                Read press release →
              </a>
              <a
                href={companyUrl}
                style={{
                  display: "inline-block",
                  padding: "8px 14px",
                  marginLeft: 6,
                  color: COLORS.textDim,
                  textDecoration: "none",
                  fontSize: 12,
                }}
              >
                Chart & history
              </a>
            </div>
          </td>
        </tr>
      </tbody>
    </table>
  );
}

function RowList({ rows, siteUrl }: { rows: LeaderboardRow[]; siteUrl: string }) {
  return (
    <table
      role="presentation"
      width="100%"
      cellPadding={0}
      cellSpacing={0}
      style={{
        border: `1px solid ${COLORS.border}`,
        borderRadius: 8,
        backgroundColor: COLORS.surface,
      }}
    >
      <tbody>
        {rows.map((row, i) => (
          <tr
            key={row.intercept_id}
            style={{
              borderTop: i === 0 ? "none" : `1px solid ${COLORS.border}`,
            }}
          >
            <td style={{ padding: "12px 14px" }}>
              <DigestRow row={row} siteUrl={siteUrl} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function DigestRow({ row, siteUrl }: { row: LeaderboardRow; siteUrl: string }) {
  const interceptText = formatInterceptSummary({
    grade: row.grade,
    gradeUnit: row.grade_unit,
    commodity: row.commodity,
    widthMeters: row.width_m,
    fromMeters: row.from_m,
    toMeters: row.to_m,
  });
  const scoreColor =
    row.ore_score >= 75
      ? COLORS.scoreHigh
      : row.ore_score >= 50
        ? COLORS.scoreMid
        : COLORS.scoreLow;

  return (
    <table role="presentation" width="100%" cellPadding={0} cellSpacing={0}>
      <tbody>
        <tr>
          <td style={{ width: 42, verticalAlign: "top" }}>
            <span
              style={{
                display: "inline-block",
                padding: "3px 7px",
                borderRadius: 5,
                fontFamily: MONO_STACK,
                fontWeight: 700,
                fontSize: 13,
                color: scoreColor,
                backgroundColor: `${scoreColor}22`,
                border: `1px solid ${scoreColor}55`,
              }}
            >
              {Math.round(row.ore_score)}
            </span>
          </td>
          <td style={{ paddingLeft: 10 }}>
            <a
              href={`${siteUrl}/company/${row.company_exchange.toLowerCase()}/${row.company_ticker}`}
              style={{
                color: COLORS.text,
                fontSize: 13,
                fontWeight: 600,
                textDecoration: "none",
              }}
            >
              {row.company_name}{" "}
              <span
                style={{
                  fontFamily: MONO_STACK,
                  fontSize: 11,
                  color: COLORS.textMuted,
                  fontWeight: 400,
                }}
              >
                {formatExchange(row.company_exchange)}:{row.company_ticker}
              </span>
            </a>
            <a
              href={row.release_url}
              style={{
                display: "block",
                fontFamily: MONO_STACK,
                fontSize: 12,
                color: COLORS.textDim,
                textDecoration: "none",
                marginTop: 3,
                lineHeight: 1.5,
              }}
            >
              {interceptText}
            </a>
          </td>
        </tr>
      </tbody>
    </table>
  );
}

function Footer({
  unsubscribeUrl,
  settingsUrl,
}: {
  unsubscribeUrl: string;
  settingsUrl: string;
}) {
  return (
    <table
      role="presentation"
      width="100%"
      cellPadding={0}
      cellSpacing={0}
      style={{ borderTop: `1px solid ${COLORS.border}` }}
    >
      <tbody>
        <tr>
          <td style={{ padding: "16px 0 0", fontSize: 11, color: COLORS.textMuted, lineHeight: 1.6 }}>
            <p style={{ margin: 0 }}>
              OreCharts aggregates publicly disclosed drill results from
              Canadian junior miners. AuEq grades use spot metal prices and
              assume 100% recovery. Nothing here is investment advice.
            </p>
            <p style={{ margin: "12px 0 0" }}>
              <a href={settingsUrl} style={{ color: COLORS.textDim, textDecoration: "underline" }}>
                Email preferences
              </a>
              {" · "}
              <a href={unsubscribeUrl} style={{ color: COLORS.textDim, textDecoration: "underline" }}>
                Unsubscribe (one click)
              </a>
            </p>
          </td>
        </tr>
      </tbody>
    </table>
  );
}
