import { Suspense } from "react";
import { pageContext, qs } from "@/lib/page-context";
import {
  adStatsFor, previousRange, changeSince, rollupByChannel, statsFor, timeseries, totals,
} from "@/lib/metrics/aggregate";
import { ensureFreshStats } from "@/lib/engine/freshness";
import { buildHeatmap, DAY_NAMES } from "@/lib/engine/besttime";
import { channelMeta } from "@/lib/platforms/registry";
import { TopBar } from "@/components/shell";
import { Card, SectionTitle, Stat, Badge, Dot, Bar, fmt } from "@/components/ui";
import { TrendArea, VIZ } from "@/components/charts";
import { YouTubeSnapshotBlock } from "@/components/analytics/youtube-snapshot-block";
import { YouTubeSection } from "@/components/analytics/youtube-section";
import { SocialOverview } from "@/components/analytics/social-overview";
import { AdsCard } from "@/components/analytics/ads-card";
import { UploadPostLiveStudioLazy } from "@/components/analytics/uploadpost-live-studio-lazy";
import { CardSkeleton } from "@/components/skeletons";
import { RefreshOnce } from "@/components/refresh-once";
import { refusal } from "@/lib/auth/page-gate";

export const dynamic = "force-dynamic";

export default async function AnalyticsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const refused = await refusal();
  if (refused) return refused;

  const sp = await searchParams;
  // Rows older than ten minutes kick a background refresh; the page renders the
  // store as it stands and RefreshOnce pulls the new numbers in a moment later.
  const { db, brand, brandId, range, days } = await pageContext(sp);
  // Kicked, never awaited: the render does not wait on YouTube/connector APIs.
  const fresh = await ensureFreshStats(brandId);
  const link = qs(sp);

  const stats = statsFor(db, brandId);
  const t = totals(stats, range);
  const tPrev = totals(stats, previousRange(range));
  const channels = rollupByChannel(stats, range);
  const series = timeseries(stats, range);

  // The heatmap comes back empty when this brand has no published post with
  // metrics — there is no history to shrink towards, so there is nothing to plot.
  const heat = buildHeatmap(db, brandId);
  const maxHeat = Math.max(...heat.map((c) => c.score), 0.001);

  const published = db.posts
    .filter((p) => p.brandId === brandId && p.status === "published" && p.metrics && p.publishedAt && p.publishedAt >= `${range.from}T00:00:00`)
    .sort((a, b) => (b.metrics?.reach ?? 0) - (a.metrics?.reach ?? 0));

  // Format performance table — reach and engagement per format.
  const formatRows = new Map<string, { n: number; reach: number; er: number; retention: number }>();
  for (const p of published) {
    for (const tg of p.targets) {
      const row = formatRows.get(tg.format) ?? { n: 0, reach: 0, er: 0, retention: 0 };
      row.n += 1;
      row.reach += p.metrics?.reach ?? 0;
      row.er += p.metrics?.engagementRate ?? 0;
      row.retention += p.metrics?.retention3s ?? 0;
      formatRows.set(tg.format, row);
    }
  }
  const formats = [...formatRows.entries()]
    .map(([format, r]) => ({ format, n: r.n, reach: r.reach / r.n, er: r.er / r.n, retention: r.retention / r.n }))
    .sort((a, b) => b.reach - a.reach);
  const maxFormatReach = Math.max(...formats.map((f) => f.reach), 1);

  return (
    <>
      <TopBar brands={db.brands} brandId={brandId} title="Analytics" subtitle={`${brand.name} · live multi-platform performance`} />

      <div className="space-y-6 p-4 sm:p-6 lg:p-7">
        <UploadPostLiveStudioLazy brandId={brandId} days={days} />

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Stat label="Impressions" value={fmt.n(t.impressions)} delta={changeSince(t.impressions, tPrev.impressions)} />
          <Stat label="Reach" value={fmt.n(t.reach)} delta={changeSince(t.reach, tPrev.reach)} />
          <Stat label="Engagements" value={fmt.n(t.engagements)} delta={changeSince(t.engagements, tPrev.engagements)} sub={fmt.pct(t.engagementRate, 2)} />
          <Stat label="Link clicks" value={fmt.n(t.linkClicks)} delta={changeSince(t.linkClicks, tPrev.linkClicks)} />
          <Stat label="Posts" value={String(t.posts)} delta={changeSince(t.posts, tPrev.posts)} sub={`${(t.posts / days * 7).toFixed(1)}/week`} />
        </div>

        <SocialOverview db={db} brandId={brandId} range={range} lastSyncedAt={fresh.lastSyncedAt} link={link} />

        <Card>
          <SectionTitle title="Everything over time" hint="All channels combined" />
          <TrendArea
            data={series}
            series={[
              { key: "impressions", name: "Impressions", color: VIZ[0] },
              { key: "reach", name: "Reach", color: VIZ[1] },
              { key: "engagements", name: "Engagements", color: VIZ[2] },
              { key: "linkClicks", name: "Link clicks", color: VIZ[3] },
            ]}
            height={280}
          />
        </Card>

        <div className="grid gap-5 xl:grid-cols-2">
          <Card>
            <SectionTitle
              title="When your audience actually responds"
              hint="Engagement rate by day and hour, evened out so one lucky post does not mislead"
            />
            {heat.length === 0 ? (
              <p className="py-10 text-center text-[14px] text-mist-400">
                No timing signal yet. This grid is built only from {brand.name}&apos;s own published posts,
                so it stays empty until the first ones go out and report their metrics.
              </p>
            ) : (
              <>
                <div tabIndex={0} className="overflow-x-auto">
                  <div className="min-w-[560px]">
                    <div className="mb-1 grid grid-cols-[34px_repeat(24,1fr)] gap-[2px]">
                      <span />
                      {Array.from({ length: 24 }).map((_, h) => (
                        <span key={h} className="tnum text-center text-[11px] text-mist-500">{h % 3 === 0 ? h : ""}</span>
                      ))}
                    </div>
                    {[1, 2, 3, 4, 5, 6, 0].map((day) => (
                      <div key={day} className="mb-[2px] grid grid-cols-[34px_repeat(24,1fr)] gap-[2px]">
                        <span className="text-[11px] leading-4 text-mist-400">{DAY_NAMES[day]}</span>
                        {Array.from({ length: 24 }).map((_, hour) => {
                          const c = heat.find((x) => x.day === day && x.hour === hour);
                          if (!c) return <span key={hour} className="h-4 rounded-[2px]" style={{ background: "color-mix(in srgb, var(--a-500) 8%, transparent)" }} />;
                          const intensity = c.score / maxHeat;
                          return (
                            <span
                              key={hour}
                              title={`${DAY_NAMES[day]} ${hour}:00 — ${c.raw.toFixed(1)}% from ${c.samples} post(s)`}
                              className="h-4 rounded-[2px]"
                              style={{
                                background: `color-mix(in srgb, var(--a-500) ${Math.round(8 + intensity * 92)}%, transparent)`,
                                outline: c.samples >= 3 ? "1px solid var(--color-mist-400)" : "none",
                              }}
                            />
                          );
                        })}
                      </div>
                    ))}
                  </div>
                </div>
                <p className="mt-2 text-[12px] text-mist-400">
                  Outlined cells are based on 3 or more posts. The rest are estimates.
                </p>
              </>
            )}
          </Card>

          <Card>
            <SectionTitle title="Format performance" hint="Average per post, this period" />
            {formats.length === 0 ? (
              <p className="py-6 text-center text-[14px] text-mist-400">
                Nothing published in the last {days} days, so there is no format to compare.
              </p>
            ) : (
              <div className="space-y-3">
                {formats.map((f) => (
                  <div key={f.format}>
                    <div className="mb-1 flex items-center gap-2 text-[13px]">
                      <span className="w-16 capitalize text-mist-300">{f.format}</span>
                      <span className="tnum text-mist-400">{f.n} posts</span>
                      <span className="tnum ml-auto text-mist-100">{fmt.n(f.reach)} reach</span>
                      <span className="tnum w-12 text-right text-mist-400">{fmt.pct(f.er, 1)}</span>
                    </div>
                    <Bar value={f.reach} max={maxFormatReach} />
                  </div>
                ))}
              </div>
            )}

            <div className="mt-5">
              <SectionTitle title="Channel table" />
              {channels.length === 0 ? (
                <p className="py-6 text-center text-[14px] text-mist-400">
                  No channel reported any activity in this period.
                </p>
              ) : (
                <div tabIndex={0} className="overflow-x-auto">
                <table className="w-full text-[13px] min-w-[500px]">
                  <thead>
                    <tr className="border-b border-ink-800 text-left text-[12px]  text-mist-400">
                      <th className="py-1.5 font-medium">Channel</th>
                      <th className="py-1.5 text-right font-medium">Followers</th>
                      <th className="py-1.5 text-right font-medium">Net</th>
                      <th className="py-1.5 text-right font-medium">Impr.</th>
                      <th className="py-1.5 text-right font-medium">Eng. rate</th>
                    </tr>
                  </thead>
                  <tbody>
                    {channels.map((c) => (
                      <tr key={c.channel} className="border-b border-ink-800/60 last:border-0">
                        <td className="py-1.5">
                          <span className="flex items-center gap-1.5">
                            <Dot color={channelMeta(c.channel).color} />
                            {channelMeta(c.channel).label}
                          </span>
                        </td>
                        <td className="tnum py-1.5 text-right">{fmt.n(c.followers)}</td>
                        <td className={`tnum py-1.5 text-right ${c.followerDelta >= 0 ? "text-good-400" : "text-bad-400"}`}>
                          {c.followerDelta >= 0 ? "+" : ""}{fmt.n(c.followerDelta)}
                        </td>
                        <td className="tnum py-1.5 text-right">{fmt.n(c.impressions)}</td>
                        <td className="tnum py-1.5 text-right">{fmt.pct(c.engagementRate, 2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
              )}
            </div>
          </Card>
        </div>

        <Card>
          <SectionTitle title="Top content" hint="Ranked by reach, with the 3-second hook score that drove it" />
          {published.length === 0 ? (
            <p className="py-10 text-center text-[14px] text-mist-400">
              No posts have been published for {brand.name} in the last {days} days. Publish a post
              and results land here once each channel reports back.
            </p>
          ) : (
            <div tabIndex={0} className="overflow-x-auto">
            <table className="w-full text-[13px] min-w-[600px]">
              <thead>
                <tr className="border-b border-ink-800 text-left text-[12px]  text-mist-400">
                  <th className="py-2 font-medium">Post</th>
                  <th className="py-2 font-medium">Channels</th>
                  <th className="py-2 text-right font-medium">Reach</th>
                  <th className="py-2 text-right font-medium">Eng.</th>
                  <th className="py-2 text-right font-medium">Rate</th>
                  <th className="py-2 text-right font-medium">3s hook</th>
                  <th className="py-2 text-right font-medium">Saves</th>
                </tr>
              </thead>
              <tbody>
                {published.slice(0, 10).map((p) => (
                  <tr key={p.id} className="border-b border-ink-800/60 last:border-0 hover:bg-ink-850/40">
                    <td className="max-w-[320px] truncate py-2 text-mist-200">{p.caption}</td>
                    <td className="py-2">
                      <span className="flex gap-1">
                        {p.targets.map((tg) => (
                          <span key={tg.connectionId} className="h-2 w-2 rounded-full" style={{ background: channelMeta(tg.channel).color }} title={channelMeta(tg.channel).label} />
                        ))}
                      </span>
                    </td>
                    <td className="tnum py-2 text-right">{fmt.n(p.metrics?.reach ?? 0)}</td>
                    <td className="tnum py-2 text-right text-mist-300">
                      {fmt.n((p.metrics?.likes ?? 0) + (p.metrics?.comments ?? 0) + (p.metrics?.shares ?? 0) + (p.metrics?.saves ?? 0))}
                    </td>
                    <td className="tnum py-2 text-right">{fmt.pct(p.metrics?.engagementRate ?? 0, 1)}</td>
                    <td className="py-2 text-right">
                      <Badge tone={(p.metrics?.retention3s ?? 0) >= 0.65 ? "good" : (p.metrics?.retention3s ?? 0) >= 0.45 ? "warn" : "bad"}>
                        {fmt.pct((p.metrics?.retention3s ?? 0) * 100, 0)}
                      </Badge>
                    </td>
                    <td className="tnum py-2 text-right text-mist-300">{fmt.n(p.metrics?.saves ?? 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          )}
        </Card>

        {/* YouTube: synced series + live totals; renders nothing when not connected */}
        {/* Live YouTube totals are fetched server-side; stream them in rather
            than holding the whole page on the API. */}
        <Suspense fallback={<CardSkeleton rows={4} />}>
          <YouTubeSection db={db} brandId={brandId} range={range} days={days} lastSyncedAt={fresh.lastSyncedAt} />
        </Suspense>

        <AdsCard rows={adStatsFor(db, brandId, range)} days={days} link={link} />

        {/* YouTube live overview — renders itself only when YouTube is connected */}
        <YouTubeSnapshotBlock brandId={brandId} />
        <RefreshOnce />
      </div>
    </>
  );
}
