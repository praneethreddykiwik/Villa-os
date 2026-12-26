import type { Brand, Suggestion } from "../types";
import type { Totals, AdTotals } from "../metrics/aggregate";
import { complete } from "./provider";

/**
 * The "what happened and what to do" paragraph at the top of the dashboard and
 * every client report.
 *
 * The LLM is never given the raw database — only the already-computed totals and
 * the already-ranked suggestions. It rewrites, it does not analyse. That is what
 * stops it inventing a number that is not in the data.
 */

export interface NarrativeInput {
  brand: Brand;
  period: string;
  totals: Totals;
  previousTotals: Totals;
  ads: AdTotals;
  previousAds: AdTotals;
  suggestions: Suggestion[];
}

export async function executiveSummary(input: NarrativeInput): Promise<string> {
  const facts = buildFacts(input);
  const text = await complete({
    system:
      "You write the opening paragraph of a marketing report for a business owner who is not a marketer. " +
      "Three to five sentences. Lead with the single most important movement. Use only the numbers given — " +
      "never invent, never round misleadingly. Say what to do next in plain words. No bullet points, no headings.",
    prompt: `Business: ${input.brand.name} (${input.brand.industry})\nPeriod: ${input.period}\n\nFacts:\n${facts}\n\nWrite the summary.`,
    maxTokens: 500,
    temperature: 0.5,
  });
  return text?.trim() ?? deterministicSummary(input);
}

function pct(now: number, before: number): string {
  if (!before) return "n/a";
  const d = ((now - before) / before) * 100;
  return `${d >= 0 ? "+" : ""}${d.toFixed(1)}%`;
}

function buildFacts(i: NarrativeInput): string {
  return [
    `Impressions ${i.totals.impressions.toLocaleString("en-IN")} (${pct(i.totals.impressions, i.previousTotals.impressions)})`,
    `Reach ${i.totals.reach.toLocaleString("en-IN")} (${pct(i.totals.reach, i.previousTotals.reach)})`,
    `Engagements ${i.totals.engagements.toLocaleString("en-IN")} (${pct(i.totals.engagements, i.previousTotals.engagements)})`,
    `Engagement rate ${i.totals.engagementRate.toFixed(2)}%`,
    `Net new followers ${i.totals.followerDelta.toLocaleString("en-IN")}`,
    `Posts published ${i.totals.posts}`,
    `Ad spend ₹${i.ads.spend.toFixed(0)} (${pct(i.ads.spend, i.previousAds.spend)})`,
    `ROAS ${i.ads.roas.toFixed(2)}x (was ${i.previousAds.roas.toFixed(2)}x)`,
    `CPA ₹${i.ads.cpa.toFixed(2)}, CTR ${i.ads.ctr.toFixed(2)}%, CPM ₹${i.ads.cpm.toFixed(2)}`,
    `Conversions ${i.ads.conversions.toFixed(0)} worth ₹${i.ads.conversionValue.toFixed(0)}`,
    `Top recommendations: ${i.suggestions.slice(0, 3).map((s) => s.title).join(" | ") || "none"}`,
  ].join("\n");
}

/** Rule-based summary used when no API key is configured. */
export function deterministicSummary(i: NarrativeInput): string {
  const lead = i.suggestions[0];
  const n = (v: number, one: string, many = `${one}s`) => `${v.toLocaleString("en-IN")} ${v === 1 ? one : many}`;

  // Say only what happened. A sentence of zeroes reads as a fault.
  const parts: string[] = [];
  const before = i.previousTotals.impressions;
  const move = before ? ((i.totals.impressions - before) / before) * 100 : 0;
  // From a tiny base a percentage is noise, so give the two figures instead.
  const compared = !before ? "" : before < 100 ? `, against ${before.toLocaleString("en-IN")} the period before`
    : `, ${move >= 0 ? "up" : "down"} ${Math.abs(move).toFixed(0)}% on the period before`;
  parts.push(`Over ${i.period}, your posts were seen ${n(i.totals.impressions, "time")} by ${n(i.totals.reach, "person", "people")}${compared}.`);
  if (i.totals.posts > 0 || i.totals.followerDelta !== 0) {
    parts.push(`You published ${n(i.totals.posts, "post")} and gained ${n(i.totals.followerDelta, "follower")}.`);
  }
  if (i.ads.spend > 0) {
    parts.push(`Ads cost ₹${Math.round(i.ads.spend).toLocaleString("en-IN")} and brought back ₹${Math.round(i.ads.conversionValue).toLocaleString("en-IN")}, or ${i.ads.roas.toFixed(2)} times the spend.`);
  }
  if (lead) parts.push(`Next: ${leadClause(lead)}`);
  return parts.join(" ");
}

/**
 * Phrase the lead recommendation's impact in the right register for its unit.
 * A blanket "worth roughly 1 posts" reads like a template failure, and one
 * clumsy sentence undermines the credibility of every number above it.
 */
function leadClause(lead: Suggestion): string {
  const { value, unit, metric } = lead.projectedImpact;
  const title = lead.title.charAt(0).toLowerCase() + lead.title.slice(1);
  if (unit.startsWith("₹")) {
    return `${title} — worth about ₹${Math.round(value).toLocaleString("en-IN")}${unit === "₹/30d" ? " over the next 30 days" : ""}.`;
  }
  if (unit === "%" || unit.startsWith("%")) return `${title} — around ${Math.round(value)}% on ${metric.toLowerCase()}.`;
  if (unit === "people") return `${title} — roughly ${Math.round(value).toLocaleString("en-IN")} more people reached.`;
  return `${title}.`;
}

/** One-line "why this matters" used on suggestion cards when space is tight. */
export function shortWhy(s: Suggestion): string {
  return `${s.projectedImpact.metric}: ${s.projectedImpact.value.toLocaleString("en-IN")} ${s.projectedImpact.unit} · ${Math.round(s.confidence * 100)}% confidence`;
}
