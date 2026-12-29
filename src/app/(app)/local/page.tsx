import { dayMonthYear } from "@/lib/when";
import { pageContext } from "@/lib/page-context";
import { localVisibility } from "@/lib/ai/signals";
import { rollupByChannel, statsFor, timeseries, totals, previousRange, changeSince } from "@/lib/metrics/aggregate";
import { TopBar } from "@/components/shell";
import { Card, SectionTitle, Stat, Badge, fmt } from "@/components/ui";
import { TrendArea, VIZ } from "@/components/charts";
import { SuggestionCard } from "@/components/suggestion-card";
import { refusal } from "@/lib/auth/page-gate";

export const dynamic = "force-dynamic";

/**
 * Rank 1–3 green, 4–10 amber, 11+ red — the standard local-pack reading.
 *
 * These are deliberately the darker end of each hue rather than the bright
 * mid-tones a status palette usually reaches for. The cell carries a rank
 * number in white on top of the fill, and white on a 500-weight amber is about
 * 1.7:1 — the number is legible only if you already know what it says. Each
 * value below clears 4.5:1 against white, and because the fill is a fixed
 * colour in both themes the ratio holds whichever way the surface flips.
 */
const RANK_FILL = { top: "#15803d", mid: "#b45309", low: "#be123c" } as const;

function rankColor(rank: number): string {
  if (rank <= 3) return RANK_FILL.top;
  if (rank <= 10) return RANK_FILL.mid;
  return RANK_FILL.low;
}

export default async function LocalPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const refused = await refusal();
  if (refused) return refused;

  const sp = await searchParams;
  const { db, brand, brandId, range } = await pageContext(sp);

  const cells = db.rankGrid.filter((c) => c.brandId === brandId);
  const keywords = [...new Set(cells.map((c) => c.keyword))];
  const suggestions = localVisibility(db, brandId);

  const stats = statsFor(db, brandId).filter((s) => s.channel === "google_business");
  const t = totals(stats, range);
  const tPrev = totals(stats, previousRange(range));
  const series = timeseries(stats, range);
  const gbp = rollupByChannel(stats, range)[0];

  const competitors = db.competitors.filter((c) => c.brandId === brandId);

  return (
    <>
      <TopBar brands={db.brands} brandId={brandId} title="Local visibility" subtitle={`Google Business Profile & local pack · ${brand.name}`} />

      <div className="space-y-6 p-4 sm:p-6 lg:p-7">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Profile views" value={fmt.n(t.impressions)} delta={changeSince(t.impressions, tPrev.impressions)} sub="Search + Maps combined" />
          <Stat label="Interactions" value={fmt.n(t.engagements)} delta={changeSince(t.engagements, tPrev.engagements)} sub="calls, directions, clicks" />
          <Stat label="Website clicks" value={fmt.n(t.linkClicks)} delta={changeSince(t.linkClicks, tPrev.linkClicks)} sub="from the profile" />
          <Stat
            label="Top-3 coverage"
            value={fmt.pct((cells.filter((c) => c.rank <= 3).length / (cells.length || 1)) * 100, 0)}
            sub={`across ${keywords.length} tracked keywords`}
          />
        </div>

        <div className="grid gap-5 xl:grid-cols-2">
          {keywords.map((kw) => {
            const kwCells = cells.filter((c) => c.keyword === kw);
            const columns = Math.max(0, ...kwCells.map((c) => c.col)) - Math.min(0, ...kwCells.map((c) => c.col)) + 1;
            const avg = kwCells.reduce((a, c) => a + c.rank, 0) / kwCells.length;
            return (
              <Card key={kw}>
                <SectionTitle
                  title={`"${kw}"`}
                  hint={`Average position ${avg.toFixed(1)} across ${kwCells.length} points around the business`}
                  action={<Badge tone={avg <= 3 ? "good" : avg <= 8 ? "warn" : "bad"}>avg {avg.toFixed(1)}</Badge>}
                />
                {/* The map-grid view: each cell is a search from that point. */}
                <div className="relative overflow-hidden rounded-xl bg-ink-850 p-4">
                  <div
                    className="absolute inset-0 opacity-[0.13]"
                    style={{
                      backgroundImage:
                        "linear-gradient(#93a0bb 1px, transparent 1px), linear-gradient(90deg, #93a0bb 1px, transparent 1px)",
                      backgroundSize: "34px 34px",
                    }}
                  />
                  <div className="relative mx-auto grid max-w-[400px] gap-2" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
                    {kwCells
                      .slice().sort((a, b) => a.row - b.row || a.col - b.col)
                      .map((c) => (
                        <div
                          key={`${c.row}-${c.col}`}
                          title={`${c.lat.toFixed(3)}, ${c.lng.toFixed(3)} — rank ${c.rank}`}
                          className="tnum grid aspect-square place-items-center rounded-full text-[14px] font-bold text-white"
                          style={{ background: rankColor(c.rank) }}
                        >
                          {c.rank >= 20 ? "20+" : c.rank}
                        </div>
                      ))}
                  </div>
                </div>
                <div className="mt-3 flex items-center gap-4 text-[12px] text-mist-400">
                  <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-[#15803d]" /> top 3</span>
                  <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-[#b45309]" /> 4–10</span>
                  <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-[#be123c]" /> 11+</span>
                  <span className="ml-auto">Captured {dayMonthYear(kwCells[0].capturedAt)}</span>
                </div>
              </Card>
            );
          })}
        </div>

        <div className="grid gap-5 xl:grid-cols-3">
          <Card className="xl:col-span-2">
            <SectionTitle title="Google Business Profile activity" hint="Views and interactions from Search and Maps" />
            <TrendArea
              data={series}
              series={[
                { key: "impressions", name: "Profile views", color: VIZ[0] },
                { key: "engagements", name: "Interactions", color: VIZ[2] },
                { key: "linkClicks", name: "Website clicks", color: VIZ[3] },
              ]}
              height={220}
            />
            {gbp && (
              <div className="mt-3 grid grid-cols-3 gap-3 text-[13px]">
                <div><div className="text-mist-400">Engagement rate</div><div className="tnum font-medium">{fmt.pct(gbp.engagementRate, 2)}</div></div>
                <div><div className="text-mist-400">Posts published</div><div className="tnum font-medium">{gbp.posts}</div></div>
                <div><div className="text-mist-400">Reach</div><div className="tnum font-medium">{fmt.n(gbp.reach)}</div></div>
              </div>
            )}
          </Card>

          <Card>
            <SectionTitle title="Competitors nearby" hint="Rating, reviews and estimated ad spend" />
            <div className="space-y-2.5">
              {competitors.map((c) => (
                <div key={c.id} className="rounded-lg border border-ink-700 p-2.5">
                  <div className="flex items-center gap-2">
                    <span className="flex-1 truncate text-[14px] font-medium text-mist-100">{c.name}</span>
                    <Badge tone={c.rating >= 4.5 ? "good" : c.rating >= 4 ? "warn" : "bad"}>{c.rating.toFixed(1)}★</Badge>
                  </div>
                  <div className="mt-1.5 grid grid-cols-3 gap-2 text-[12px] text-mist-400">
                    <div><div>Reviews</div><div className="tnum text-mist-200">{c.reviewCount}</div></div>
                    <div><div>Posts/wk</div><div className="tnum text-mist-200">{c.postsPerWeek}</div></div>
                    <div><div>Est. spend</div><div className="tnum text-mist-200">{fmt.moneyCompact(c.estimatedAdSpend30d)}</div></div>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </div>

        {suggestions.length > 0 && (
          <div>
            <SectionTitle title="How to win the weak cells" hint="Read from the grid above" />
            <div className="space-y-2.5">
              {suggestions.map((s) => (
                <SuggestionCard key={s.id} s={s} />
              ))}
            </div>
          </div>
        )}
      </div>
    </>
  );
}
