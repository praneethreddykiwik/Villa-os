import { isSampleAccount, sampleNetwork } from "@/lib/sample";
import { NextRequest, NextResponse } from "next/server";
import { guard } from "@/lib/auth/guard";
import { assertBrandAccess, requireSession } from "@/lib/auth/session";
import { apiError } from "@/lib/auth/http";
import { connectedAccount, daily, publishedOn, reported } from "@/lib/channels/reported";
import { read, resolveBrandId } from "@/lib/db";
import { uploadPostApiKey, uploadPostUser } from "@/lib/uploadpost/client";

export const dynamic = "force-dynamic";

export interface FacebookUploadItem {
  id: string;
  platformPostId: string | null;
  postUrl: string | null;
  videoUrl?: string | null;
  title: string;
  caption: string;
  mediaType: string;
  uploadedAt: string;
  status: "completed" | "failed" | "processing";
  pageId: string | null;
  pageName: string;
  changes?: string[];
  error?: string | null;
  reach?: number;
  impressions?: number;
  likes?: number;
  comments?: number;
}

const cache = new Map<string, { until: number; analytics: unknown; profile: unknown }>();

/** Reads only: opening a page must never reconnect an account or add a post. */
export async function GET(req: NextRequest) {
  const denied = await guard("marketing.read");
  if (denied) return denied;
  try {
    const db = read();
    const brandId = resolveBrandId(db, req.nextUrl.searchParams.get("brandId"));
    assertBrandAccess(await requireSession(), brandId);
    const conn = connectedAccount(db.connections, brandId, "facebook");
    if (!conn) return NextResponse.json({ ok: false, error: "Facebook is not connected yet." });

    const key = uploadPostApiKey();
    let live = isSampleAccount(conn) ? { until: Infinity, analytics: sampleNetwork(db, conn) as unknown, profile: null as unknown } : cache.get(conn.id);
    if (key && (!live || live.until < Date.now())) {
      const user = encodeURIComponent(uploadPostUser());
      const get = (path: string) =>
        fetch(`https://api.upload-post.com/api/${path}`, {
          headers: { Authorization: `Apikey ${key}` },
          cache: "no-store",
          signal: AbortSignal.timeout(8000),
        }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      const users = await get(`uploadposts/users?user=${user}`);
      const profile = users?.profiles?.find((p: { username?: string }) => p.username === uploadPostUser()) ?? null;
      const page = profile?.facebook_page_id ? `&page_id=${encodeURIComponent(profile.facebook_page_id)}` : "";
      const analytics = await get(`analytics/${user}?platforms=facebook${page}`);
      live = { until: Date.now() + 60_000, analytics: analytics?.facebook ?? null, profile };
      if (live.analytics) cache.set(conn.id, live);
    }

    const stats = live?.analytics;
    const profile = (live?.profile ?? {}) as { facebook_page_id?: string; facebook_page_name?: string; social_accounts?: { facebook?: { display_name?: string } } };
    const pageId = profile.facebook_page_id ?? null;
    const name = profile.facebook_page_name || conn.handle;
    const series = (k: string) => daily((stats as Record<string, unknown> | null | undefined)?.[k]);

    return NextResponse.json({
      ok: true,
      page: {
        id: pageId ?? "",
        name,
        manager: profile.social_accounts?.facebook?.display_name ?? "",
        url: pageId ? `https://www.facebook.com/${encodeURIComponent(pageId)}` : "",
      },
      totals: {
        reach: reported(stats, "reach"),
        impressions: reported(stats, "impressions"),
        plays: reported(stats, "views", "impressions"),
        followers: reported(stats, "followers"),
        likes: reported(stats, "likes"),
        comments: reported(stats, "comments"),
      },
      timeseries: { reach: series("reach_timeseries"), impressions: series("impressions_timeseries") },
      posts: publishedOn(db.posts, brandId, "facebook").map(({ post, target }): FacebookUploadItem => ({
        id: target.externalId!,
        platformPostId: target.externalId!,
        postUrl: target.permalink ?? null,
        videoUrl: null,
        title: target.caption || post.caption,
        caption: target.caption || post.caption,
        mediaType: target.format,
        uploadedAt: post.publishedAt ?? post.updatedAt,
        status: "completed",
        pageId,
        pageName: name,
        reach: post.metrics?.reach,
        impressions: post.metrics?.impressions,
        likes: post.metrics?.likes,
        comments: post.metrics?.comments,
      })),
      live: Boolean(stats),
      sample: isSampleAccount(conn),
      lastSyncedAt: new Date().toISOString(),
    });
  } catch (e) {
    return apiError(e);
  }
}
