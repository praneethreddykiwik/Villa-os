import { dayKey } from "./when";
import { inRange, lastNDays, statsFor } from "./metrics/aggregate";
import { publishedOn } from "./channels/reported";
import type { ChannelId, Connection, Database, DailyStat } from "./types";
import type { RecentPost, SocialChannel, SocialChannelAnalytics } from "./uploadpost/analytics";
import type { YouTubeCommentThread, YouTubeSnapshot } from "./youtube/public";
import type { RecentComment } from "./youtube/studio";

/**
 * SAMPLE ACCOUNTS, for showing the dashboard to someone.
 *
 * scripts/demo-data.mjs adds accounts whose `externalId` starts with "sample:"
 * and invented figures beside them. Two rules hold everywhere:
 *
 *  - they are never usable: no sync, no publishing, no question to a network
 *    (`isUsableConnection` says no, and the publisher skips them), and
 *  - the screens say "sample" wherever their figures appear.
 *
 * Connecting the real account takes the sample one away.
 */
export const SAMPLE_PREFIX = "sample:";
const TAG = "DEMO_SAMPLE";

export function isSampleAccount(c: { externalId?: string } | null | undefined): boolean {
  return Boolean(c?.externalId?.startsWith(SAMPLE_PREFIX));
}

export function sampleAccount(db: Database, brandId: string, channel: ChannelId): Connection | undefined {
  return db.connections.find((c) => c.brandId === brandId && c.channel === channel && c.status !== "disconnected" && isSampleAccount(c));
}

/** Is any sample data in the store? Drives the notice at the top of every page. */
export function hasSampleData(db: Database): boolean {
  const tagged = (rows: readonly unknown[]) => rows.some((r) => (r as { seedTag?: string }).seedTag === TAG);
  return db.connections.some(isSampleAccount) || tagged(db.dailyStats) || tagged(db.posts);
}

/** Call inside `mutate`, before a real account is saved, so invented days never mix with measured ones. */
export function dropSampleAccount(db: Database, brandId: string, channel: ChannelId): void {
  const ids = new Set(db.connections.filter((c) => c.brandId === brandId && c.channel === channel && isSampleAccount(c)).map((c) => c.id));
  if (!ids.size) return;
  db.connections = db.connections.filter((c) => !ids.has(c.id));
  db.dailyStats = db.dailyStats.filter((s) => !ids.has(s.connectionId));
}

/* --------------------------------------- figures, in the shape each screen reads */

const PICTURES = ["", " (2)", " (3)", " (4)", " (5)", " (6)"].map((n) => encodeURI(`/Glentree Serenity${n}.jpg`));

function rowsFor(db: Database, conn: Connection, days: number): DailyStat[] {
  const range = lastNDays(days);
  return statsFor(db, conn.brandId)
    .filter((s) => s.connectionId === conn.id && inRange(s.date, range))
    .sort((a, b) => a.date.localeCompare(b.date));
}

function figures(db: Database, conn: Connection, days: number) {
  const rows = rowsFor(db, conn, days);
  const sum = (k: "reach" | "impressions" | "videoViews" | "profileVisits" | "engagements") => rows.reduce((n, r) => n + r[k], 0);
  const engagements = sum("engagements");
  const series = (k: "reach" | "impressions") => rows.map((r) => ({ date: r.date, value: r[k] }));
  return {
    followers: rows.at(-1)?.followers ?? conn.followers,
    reach: sum("reach"), impressions: sum("impressions"), views: sum("videoViews"), profileViews: sum("profileVisits"),
    likes: Math.round(engagements * 0.78), comments: Math.round(engagements * 0.05), shares: Math.round(engagements * 0.07), saves: Math.round(engagements * 0.1),
    reachSeries: series("reach"), impressionsSeries: series("impressions"),
  };
}

/** What the Instagram, Facebook and LinkedIn routes expect back from a network. */
export function sampleNetwork(db: Database, conn: Connection, days = 30) {
  const f = figures(db, conn, days);
  return {
    followers: f.followers, reach: f.reach, impressions: f.impressions, views: f.views, profileViews: f.profileViews,
    likes: f.likes, comments: f.comments, shares: f.shares, saves: f.saves,
    reach_timeseries: f.reachSeries, impressions_timeseries: f.impressionsSeries,
  };
}

export function sampleOverview(db: Database, conn: Connection): { analytics: SocialChannelAnalytics; posts: RecentPost[] } {
  const channel = conn.channel as SocialChannel;
  const f = figures(db, conn, 30);
  return {
    analytics: {
      channel, ok: true, periodDays: 30, metricLabels: {},
      availableMetrics: ["followers", "reach", "views", "impressions", "profileViews", "likes", "comments", "shares", "saves"],
      totals: { followers: f.followers, reach: f.reach, views: f.views, impressions: f.impressions, profileViews: f.profileViews, likes: f.likes, comments: f.comments, shares: f.shares, saves: f.saves },
      reachSeries: f.reachSeries, impressionsSeries: f.impressionsSeries,
    },
    posts: publishedOn(db.posts, conn.brandId, conn.channel).slice(0, 12).map(({ post, target }) => ({
      platform: channel, uploadedAt: post.publishedAt ?? post.updatedAt, success: true, platformPostId: target.externalId ?? null, postUrl: null,
      title: target.caption || post.caption, mediaType: target.format === "reel" ? "video" : "image", error: null,
      metrics: post.metrics ? { views: post.metrics.videoViews, reach: post.metrics.reach, impressions: post.metrics.impressions, likes: post.metrics.likes, comments: post.metrics.comments, shares: post.metrics.shares, saves: post.metrics.saves } : null,
    })),
  };
}

/** The /analytics top chart and channel tabs. Null when no sample account is in place. */
export function sampleAnalytics(db: Database, brandId: string, days: number) {
  const of = (channel: ChannelId) => {
    const conn = sampleAccount(db, brandId, channel);
    return conn ? { conn, f: figures(db, conn, days) } : null;
  };
  const [ig, fb, yt, li] = [of("instagram"), of("facebook"), of("youtube"), of("linkedin")];
  if (!ig && !fb && !yt && !li) return null;

  const byDate = new Map<string, { reach: number; views: number }>();
  for (const c of [ig, fb, yt, li]) {
    c?.f.reachSeries.forEach((p, i) => {
      const day = byDate.get(p.date) ?? { reach: 0, views: 0 };
      day.reach += p.value;
      day.views += c.f.impressionsSeries[i].value;
      byDate.set(p.date, day);
    });
  }
  const total = (k: "reach" | "impressions" | "likes" | "followers") => [ig, fb, yt, li].reduce((n, c) => n + (c?.f[k] ?? 0), 0);
  const account = (c: typeof ig) => ({ connected: Boolean(c), displayName: c?.conn.handle ?? "", handle: c?.conn.handle.replace(/^@/, "") ?? "", avatar: null, followers: c?.f.followers ?? 0, reach: c?.f.reach ?? 0 });

  return {
    profile: "Sample accounts",
    profiles: [],
    sample: true,
    totalTimeseries: [...byDate].sort(([a], [b]) => a.localeCompare(b)).map(([date, d]) => ({ date, reach: d.reach, views: d.views, total: Math.max(d.reach, d.views) })),
    summary: { totalReach: total("reach"), totalViews: total("impressions"), totalLikes: total("likes"), totalFollowers: total("followers") },
    platforms: {
      instagram: { ...account(ig), views: ig?.f.views || ig?.f.impressions || 0, accountsEngaged: ig?.f.profileViews ?? 0, likes: ig?.f.likes ?? 0, comments: ig?.f.comments ?? 0, shares: ig?.f.shares ?? 0, saves: ig?.f.saves ?? 0, reachTimeseries: ig?.f.reachSeries ?? [] },
      facebook: { ...account(fb), pageId: "", pageName: fb?.conn.handle ?? "", managerName: "", impressions: fb?.f.impressions ?? 0, profileViews: fb?.f.profileViews ?? 0, reachTimeseries: fb?.f.reachSeries ?? [], impressionsTimeseries: fb?.f.impressionsSeries ?? [] },
      youtube: { ...account(yt), views: yt?.f.views ?? 0, likes: yt?.f.likes ?? 0, comments: yt?.f.comments ?? 0, watchTimeMinutes: Math.round((yt?.f.views ?? 0) * 0.7), avgViewDurationSeconds: yt ? 42 : 0, reachTimeseries: yt?.f.reachSeries ?? [] },
      linkedin: { ...account(li), isPersonalProfile: false, note: "Sample LinkedIn page. Open Channels, then LinkedIn, to see its posts." },
    },
    updatedAt: new Date().toISOString(),
    days,
    stale: false,
    upstreamError: null,
  };
}

/** YouTube ids are eleven characters, and the comments route checks that. */
const videoId = (i: number) => `sample-${String(i).padStart(4, "0")}`;

export function sampleYouTube(db: Database, conn: Connection): YouTubeSnapshot {
  const videos = publishedOn(db.posts, conn.brandId, "youtube").map(({ post }, i) => ({
    id: videoId(i), title: post.caption, publishedAt: post.publishedAt ?? post.updatedAt, thumbnail: PICTURES[i % PICTURES.length],
    duration: 28 + ((i * 17) % 40), views: post.metrics?.videoViews ?? 0, likes: post.metrics?.likes ?? 0, comments: post.metrics?.comments ?? 0,
    url: "", // no such video, so no link
  }));
  const f = figures(db, conn, 180);
  return {
    channel: { channelId: "", title: conn.handle, handle: conn.handle, uploadsPlaylistId: "", thumbnail: PICTURES[0], stats: { views: f.views, subscribers: f.followers, videos: videos.length, hiddenSubscriberCount: false } },
    videos,
    fetchedAt: new Date().toISOString(),
  };
}

const REMARKS = ["Which villa is this one?", "The garden view is lovely.", "Please show the upstairs bedrooms too.", "Is the clubhouse open yet?", "Very clear, thank you."];

export function sampleThreads(id: string): YouTubeCommentThread[] {
  const n = Number(id.slice(-4)) || 0;
  return [0, 1, 2].map((i) => ({
    id: `${id}-${i}`, author: `Sample viewer ${((n + i) % 5) + 1}`, text: REMARKS[(n + i) % REMARKS.length], likeCount: (n * 3 + i) % 9,
    publishedAt: `${dayKey(Date.now() - (n * 2 + i) * 86_400_000)}T04:30:00.000Z`, replies: 0,
  }));
}

export const isSampleVideo = (id: string): boolean => /^sample-\d{4}$/.test(id);

export function sampleRecentComments(snapshot: YouTubeSnapshot): RecentComment[] {
  return snapshot.videos.slice(0, 5)
    .flatMap((v) => sampleThreads(v.id).map((t) => ({ ...t, videoId: v.id, videoTitle: v.title, videoUrl: v.url })))
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
}
