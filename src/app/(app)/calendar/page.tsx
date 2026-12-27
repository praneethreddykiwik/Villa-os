import { pageContext } from "@/lib/page-context";
import { DEFAULT_POSTING_TIMES, suggestSlots } from "@/lib/engine/besttime";
import { channelMeta } from "@/lib/platforms/registry";
import { canDo } from "@/lib/platforms/post-actions";
import { getSession, hasPermission } from "@/lib/auth/session";
import type { PostEngagement } from "@/lib/types";
import { TopBar } from "@/components/shell";
import { Card, Badge, fmt } from "@/components/ui";
import type { CalendarPost } from "@/components/calendar-view";
import { CalendarView } from "@/components/browser-only";
import { PostingTimes } from "@/components/posting-times";
import { plainError } from "@/lib/plain-error";
import { refusal } from "@/lib/auth/page-gate";

export const dynamic = "force-dynamic";

/** Only what the network reported; a missing number is left out, not shown as 0. */
function numbers(m?: PostEngagement): string | undefined {
  if (!m) return undefined;
  const parts = ([["views", m.views], ["likes", m.likes], ["comments", m.comments], ["shares", m.shares]] as const)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `${fmt.n(v!)} ${k}`);
  return parts.length ? parts.join(", ") : undefined;
}

export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const refused = await refusal();
  if (refused) return refused;

  const sp = await searchParams;
  const { db, brand, brandId } = await pageContext(sp);

  const connections = new Map(db.connections.map((c) => [c.id, c]));
  const canPublish = hasPermission(await getSession(), "marketing.publish");
  const posts: CalendarPost[] = db.posts
    .filter((p) => p.brandId === brandId && (p.scheduledAt || p.publishedAt))
    .map((p) => ({
      id: p.id,
      caption: p.caption,
      status: p.status,
      scheduledAt: (p.scheduledAt ?? p.publishedAt)!,
      autoScheduled: p.autoScheduled,
      error: p.targets.filter((t) => t.error && t.status !== "published").map((t) => plainError(t.error, channelMeta(t.channel).label))[0],
      channels: p.targets.map((t) => ({
        channel: t.channel,
        label: channelMeta(t.channel).label,
        color: channelMeta(t.channel).color,
        format: t.format,
        handle: connections.get(t.connectionId)?.handle ?? "",
        status: t.status,
        out: Boolean(t.externalId),
        link: t.permalink && /^https:\/\//.test(t.permalink) ? t.permalink : undefined,
        error: t.status === "published" || !t.error ? undefined : plainError(t.error, channelMeta(t.channel).label),
        numbers: numbers(t.metrics),
        canEdit: canDo("edit", t.channel, connections.get(t.connectionId)),
        canRemove: canDo("remove", t.channel, connections.get(t.connectionId)),
      })),
    }));

  const slots = suggestSlots(db, brandId, { count: 8 }).map((s) => ({
    isoTime: s.isoTime,
    reason: s.reason,
    confidence: s.confidence,
  }));

  // `posts` is the calendar feed, so it only holds posts that carry a scheduled
  // date. "Published all-time" is a count of everything that ever went out, so
  // it reads the brand's posts directly — a post published straight from the
  // published directly never gets a scheduledAt and would otherwise be invisible to its
  // own tile.
  const publishedAllTime = db.posts.filter((p) => p.brandId === brandId && p.status === "published").length;

  const queued = posts.filter((p) => ["scheduled", "approved", "needs_approval"].includes(p.status));
  const failed = posts.filter((p) => p.status === "failed");
  const awaiting = posts.filter((p) => p.status === "needs_approval");

  return (
    <>
      <TopBar
        brands={db.brands}
        brandId={brandId}
        title="Calendar"
        subtitle={`${queued.length} queued · ${awaiting.length} awaiting approval · ${brand.name}`}
      />

      <div className="space-y-5 p-4 sm:p-6 lg:p-7">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Card><div className="text-[12px]  text-mist-400">Scheduled</div><div className="tnum mt-1 text-2xl font-semibold">{queued.length}</div></Card>
          <Card><div className="text-[12px]  text-mist-400">Awaiting approval</div><div className="tnum mt-1 text-2xl font-semibold text-warn-400">{awaiting.length}</div></Card>
          <Card><div className="text-[12px]  text-mist-400">Failed</div><div className="tnum mt-1 text-2xl font-semibold text-bad-400">{failed.length}</div></Card>
          <Card><div className="text-[12px]  text-mist-400">Published all-time</div><div className="tnum mt-1 text-2xl font-semibold">{fmt.n(publishedAllTime)}</div></Card>
        </div>

        {failed.length > 0 && (
          <Card className="border-bad-500/30 bg-bad-500/[0.04]">
            <div className="mb-2 flex items-center gap-2">
              <Badge tone="bad">{failed.length} failed</Badge>
              <span className="text-[13px] text-mist-300">Open each one in the calendar to fix it or try again.</span>
            </div>
            {failed.map((p) => (
              <div key={p.id} className="mt-1.5 text-[13px] text-mist-400">
                <span className="text-mist-200">{p.caption.slice(0, 50)}</span> — {p.error}
              </div>
            ))}
          </Card>
        )}

        <Card>
          <CalendarView posts={posts} slots={slots} brandColor={brand.color} brandId={brandId} canPublish={canPublish} openPost={typeof sp.post === "string" ? sp.post : undefined} />
        </Card>

        <Card>
          <PostingTimes
            key={brandId}
            brandId={brandId}
            times={brand.postingTimes?.length ? brand.postingTimes : DEFAULT_POSTING_TIMES}
            zone={!brand.timezone || /^Asia\/(Kolkata|Calcutta)$/.test(brand.timezone) ? "Hyderabad" : brand.timezone.split("/").pop()!.replace(/_/g, " ")}
            canEdit={canPublish}
          />
        </Card>
      </div>
    </>
  );
}
