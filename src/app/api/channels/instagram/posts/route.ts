import { isSampleAccount, sampleNetwork } from "@/lib/sample";
import { NextRequest, NextResponse } from "next/server";
import { guard } from "@/lib/auth/guard";
import { assertBrandAccess, requireSession } from "@/lib/auth/session";
import { apiError } from "@/lib/auth/http";
import { connectedAccount, daily, publishedOn, reported } from "@/lib/channels/reported";
import { read, resolveBrandId } from "@/lib/db";
import { uploadPostApiKey, uploadPostUser } from "@/lib/uploadpost/client";

export const dynamic = "force-dynamic";

export interface InstagramMediaItem {
  id: string;
  title: string;
  caption: string;
  mediaType: "reel" | "video" | "carousel" | "image";
  permalink: string;
  thumbnail: string;
  duration?: number;
  views: number;
  reach?: number;
  impressions?: number;
  profileViews?: number;
  likes: number;
  comments: number;
  shares?: number;
  saves?: number;
  publishedAt: string;
  status: "completed" | "processing" | "failed";
}

const cache = new Map<string, { until: number; analytics: unknown; account: unknown }>();

/** Reads only: opening a page must never reconnect an account or add a post. */
export async function GET(req: NextRequest) {
  const denied = await guard("marketing.read");
  if (denied) return denied;
  try {
    const db = read();
    const brandId = resolveBrandId(db, req.nextUrl.searchParams.get("brandId"));
    assertBrandAccess(await requireSession(), brandId);
    const conn = connectedAccount(db.connections, brandId, "instagram");
    if (!conn) return NextResponse.json({ ok: false, error: "Instagram is not connected yet." });

    const key = uploadPostApiKey();
    let live = isSampleAccount(conn) ? { until: Infinity, analytics: sampleNetwork(db, conn) as unknown, account: null as unknown } : cache.get(conn.id);
    if (key && (!live || live.until < Date.now())) {
      const user = encodeURIComponent(uploadPostUser());
      const get = (path: string) =>
        fetch(`https://api.upload-post.com/api/${path}`, {
          headers: { Authorization: `Apikey ${key}` },
          cache: "no-store",
          signal: AbortSignal.timeout(8000),
        }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      const [users, analytics] = await Promise.all([
        get(`uploadposts/users?user=${user}`),
        get(`analytics/${user}?platforms=instagram`),
      ]);
      const profile = users?.profiles?.find((p: { username?: string }) => p.username === uploadPostUser());
      live = { until: Date.now() + 60_000, analytics: analytics?.instagram ?? null, account: profile?.social_accounts?.instagram ?? null };
      if (live.analytics) cache.set(conn.id, live);
    }

    const stats = live?.analytics;
    const account = (live?.account && typeof live.account === "object" ? live.account : {}) as { display_name?: string; social_images?: string };
    const handle = conn.handle.replace(/^@/, "");
    const media: InstagramMediaItem[] = publishedOn(db.posts, brandId, "instagram").map(({ post, target }) => ({
      id: target.externalId!,
      title: target.caption || post.caption,
      caption: target.caption || post.caption,
      mediaType: target.format === "reel" ? "reel" : target.format === "carousel" ? "carousel" : "image",
      permalink: target.permalink ?? "",
      thumbnail: "",
      views: post.metrics?.videoViews ?? 0,
      reach: post.metrics?.reach,
      impressions: post.metrics?.impressions,
      likes: post.metrics?.likes ?? 0,
      comments: post.metrics?.comments ?? 0,
      shares: post.metrics?.shares,
      saves: post.metrics?.saves,
      publishedAt: post.publishedAt ?? post.updatedAt,
      status: "completed",
    }));

    return NextResponse.json({
      ok: true,
      profile: {
        handle: `@${handle}`,
        displayName: account.display_name || handle,
        followers: reported(stats, "followers"),
        totalPosts: media.length,
        profilePic: account.social_images ?? "",
        url: isSampleAccount(conn) ? "" : `https://www.instagram.com/${encodeURIComponent(handle)}/`,
      },
      totals: {
        views: reported(stats, "views", "impressions"),
        reach: reported(stats, "reach"),
        impressions: reported(stats, "impressions"),
        profileViews: reported(stats, "profileViews"),
        likes: reported(stats, "likes"),
        comments: reported(stats, "comments"),
        saves: reported(stats, "saves"),
      },
      timeseries: daily((stats as { reach_timeseries?: unknown } | null)?.reach_timeseries),
      media,
      live: Boolean(stats),
      sample: isSampleAccount(conn),
      lastSyncedAt: new Date().toISOString(),
    });
  } catch (e) {
    return apiError(e);
  }
}
