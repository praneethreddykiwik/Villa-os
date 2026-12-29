import { isSampleAccount } from "@/lib/sample";
import { dayMonth } from "@/lib/when";
import Link from "next/link";
import { channelMeta, isUsableConnection } from "@/lib/platforms/registry";
import { rollupByChannel, statsFor, type Range } from "@/lib/metrics/aggregate";
import { updatedAgo, youtubeRangeRollup } from "@/lib/metrics/youtube";
import { Card, Dot, SectionTitle, fmt } from "@/components/ui";
import type { ChannelId, Database } from "@/lib/types";

/**
 * One row per connected social channel, side by side so they can be compared,, shared by /analytics and /dashboard
 * so the two never disagree. YouTube and the connector-backed Instagram /
 * Facebook / LinkedIn rows carry real synced numbers from `dailyStats`; a
 * channel with no analytics behind it yet shows what is known — follower
 * level and last post — and points to /connections.
 */
export const OVERVIEW_CHANNELS: ChannelId[] = ["instagram", "facebook", "linkedin", "youtube", "google_business"];

export function SocialOverview({
  db, brandId, range, lastSyncedAt, link = "",
}: {
  db: Database;
  brandId: string;
  range: Range;
  /** Newest YouTube sync stamp — the "Updated x min ago" label. */
  lastSyncedAt: string | null;
  link?: string;
}) {
  const stats = statsFor(db, brandId);
  const rollups = rollupByChannel(stats, range);
  const yt = youtubeRangeRollup(stats, range);
  const cards = OVERVIEW_CHANNELS.map((channel) => {
    const conns = db.connections.filter((c) => c.brandId === brandId && c.channel === channel && (isUsableConnection(c) || (isSampleAccount(c) && c.status === "connected")));
    if (conns.length === 0) return null;
    const lastPost = db.posts
      .filter((p) => p.brandId === brandId && p.status === "published" && p.publishedAt && p.targets.some((t) => t.channel === channel))
      .sort((a, b) => b.publishedAt!.localeCompare(a.publishedAt!))[0];
    return {
      channel,
      meta: channelMeta(channel),
      handles: conns.map((c) => c.handle).join(", "),
      followers: conns.reduce((n, c) => n + (c.followers ?? 0), 0),
      rollup: rollups.find((r) => r.channel === channel) ?? null,
      lastPostAt: lastPost?.publishedAt ?? null,
    };
  }).filter((c): c is NonNullable<typeof c> => c !== null);

  return (
    <Card>
      <SectionTitle
        title="Social overview"
        hint={cards.length ? "Every connected channel, what each one can report" : "No social channel is connected yet"}
        action={lastSyncedAt ? <span className="tnum text-[12px] text-mist-400">Updated {updatedAgo(lastSyncedAt)}</span> : undefined}
      />
      {cards.length === 0 ? (
        <p className="py-6 text-center text-[14px] text-mist-400">
          Connect a channel to see it here. <Link href={`/connections${link}`} className="text-mist-200 underline">Connections</Link>
        </p>
      ) : (
        <div tabIndex={0} className="-mx-4 overflow-x-auto sm:-mx-5.5">
          <table className="w-full min-w-[760px] text-[14px]">
            <thead>
              <tr className="text-left text-[13px] text-mist-400">
                <th className="px-5.5 py-2.5 font-medium">Channel</th>
                <th className="px-3 py-2.5 text-right font-medium">Followers</th>
                <th className="px-3 py-2.5 text-right font-medium">Reach</th>
                <th className="px-3 py-2.5 text-right font-medium">Views</th>
                <th className="px-3 py-2.5 text-right font-medium">Engagements</th>
                <th className="px-3 py-2.5 text-right font-medium">Posts</th>
                <th className="px-5.5 py-2.5 text-right font-medium">Last post</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-700/70">
              {cards.map((c) => {
                const r = c.rollup;
                const you = c.channel === "youtube";
                // A channel that reports nothing gets a dash, never a zero.
                const measured = Boolean(r && (r.impressions || r.reach || r.engagements || r.videoViews || r.posts));
                const show = (n: number | undefined) => (measured && n !== undefined ? fmt.n(n) : "—");
                return (
                  <tr key={c.channel}>
                    <td className="px-5.5 py-3">
                      <span className="flex items-center gap-2 font-medium text-mist-100"><Dot color={c.meta.color} />{c.meta.label}</span>
                      <span className="mt-0.5 block max-w-[220px] truncate pl-4 text-[13px] text-mist-400">{c.handles}</span>
                    </td>
                    <td className="tnum px-3 py-3 text-right font-medium text-mist-100">
                      {c.followers ? fmt.n(c.followers) : "—"}
                      {you && yt.subscriberDelta !== 0 && (
                        <span className={`block text-[12px] font-normal ${yt.subscriberDelta > 0 ? "text-good-400" : "text-bad-400"}`}>
                          {yt.subscriberDelta > 0 ? "+" : ""}{fmt.n(yt.subscriberDelta)}
                        </span>
                      )}
                    </td>
                    <td className="tnum px-3 py-3 text-right text-mist-200">{you ? "—" : show(r?.reach)}</td>
                    <td className="tnum px-3 py-3 text-right text-mist-200">{you ? fmt.n(yt.views) : show(r ? r.videoViews || r.impressions : undefined)}</td>
                    <td className="tnum px-3 py-3 text-right text-mist-200">{you ? fmt.n(yt.engagements) : show(r?.engagements)}</td>
                    <td className="tnum px-3 py-3 text-right text-mist-200">{you ? String(yt.uploads) : show(r?.posts)}</td>
                    <td className="px-5.5 py-3 text-right text-mist-300">{c.lastPostAt ? dayMonth(c.lastPostAt) : "None yet"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
