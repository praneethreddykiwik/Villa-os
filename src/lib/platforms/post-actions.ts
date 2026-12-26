import type { ChannelId, PostEngagement } from "../types";
import { isUploadPostConnection } from "../uploadpost/connections";
import { metaGraph } from "./meta";
import { BSKY_API, PINTEREST_API, THREADS_API, bskyLogin, telegramApi } from "./direct";
import { call, json } from "./http";
import { linkedinVersion } from "./others";
import { DRIVER, type PublishRequest } from "./types";

/**
 * What can be done to a post after it is out: take it down, correct the text,
 * read its numbers, answer a comment. Each network allows a different subset,
 * and the screen only offers what is listed here.
 */

type Conn = PublishRequest["connection"];
const bearer = (c: Conn) => ({ Authorization: `Bearer ${c.accessToken}` });
const LI = () => ({ "LinkedIn-Version": linkedinVersion(), "X-Restli-Protocol-Version": "2.0.0" });
const YT = "https://www.googleapis.com/youtube/v3";

async function graphDelete(id: string, token: string): Promise<void> {
  const version = process.env.META_GRAPH_VERSION ?? "v23.0";
  await call("Facebook", `https://graph.facebook.com/${version}/${id}?access_token=${encodeURIComponent(token)}`, { method: "DELETE" });
}

const REMOVE: Partial<Record<ChannelId, (c: Conn, id: string) => Promise<unknown>>> = {
  facebook: (c, id) => graphDelete(id, c.accessToken!),
  youtube: (c, id) => call("YouTube", `${YT}/videos?id=${encodeURIComponent(id)}`, { method: "DELETE", headers: bearer(c) }),
  linkedin: (c, id) => call("LinkedIn", `https://api.linkedin.com/rest/posts/${encodeURIComponent(id)}`, { method: "DELETE", headers: { ...bearer(c), ...LI() } }),
  x: (c, id) => call("X", `https://api.twitter.com/2/tweets/${id}`, { method: "DELETE", headers: bearer(c) }),
  google_business: (c, id) => call("Google Business", `https://mybusiness.googleapis.com/v4/${id}`, { method: "DELETE", headers: bearer(c) }),
  threads: (c, id) => call("Threads", `${THREADS_API}/${id}?access_token=${encodeURIComponent(c.accessToken!)}`, { method: "DELETE" }),
  pinterest: (c, id) => call("Pinterest", `${PINTEREST_API}/pins/${id}`, { method: "DELETE", headers: bearer(c) }),
  telegram: (c, id) => call("Telegram", telegramApi(c.accessToken!, "deleteMessages"), json({ chat_id: c.externalId, message_ids: id.split(",").map(Number) })),
  discord: (c, id) => call("Discord", `${c.accessToken}/messages/${id}`, { method: "DELETE" }),
  bluesky: async (c, id) => {
    const s = await bskyLogin(c.externalId, c.accessToken!);
    await call("Bluesky", `${BSKY_API}/com.atproto.repo.deleteRecord`, json({ repo: s.did, collection: "app.bsky.feed.post", rkey: id.split("/").pop() }, { Authorization: `Bearer ${s.accessJwt}` }));
  },
};

const EDIT: Partial<Record<ChannelId, (c: Conn, id: string, text: string, hasMedia: boolean) => Promise<unknown>>> = {
  facebook: (c, id, message) => metaGraph(id, { method: "POST", token: c.accessToken!, params: { message } }),
  linkedin: (c, id, commentary) =>
    call("LinkedIn", `https://api.linkedin.com/rest/posts/${encodeURIComponent(id)}`, json({ patch: { $set: { commentary } } }, { ...bearer(c), ...LI(), "X-RestLi-Method": "PARTIAL_UPDATE" })),
  telegram: (c, id, text, hasMedia) =>
    call("Telegram", telegramApi(c.accessToken!, hasMedia ? "editMessageCaption" : "editMessageText"),
      json({ chat_id: c.externalId, message_id: Number(id.split(",")[0]), [hasMedia ? "caption" : "text"]: text })),
  discord: (c, id, content) =>
    call("Discord", `${c.accessToken}/messages/${id}`, { ...json({ content, allowed_mentions: { parse: [] } }), method: "PATCH" }),
};

const count = (v: unknown): number | undefined => (v === undefined || v === null || Number.isNaN(Number(v)) ? undefined : Number(v));
type Numbers = Omit<PostEngagement, "at">;

const NUMBERS: Partial<Record<ChannelId, (c: Conn, id: string) => Promise<Numbers>>> = {
  instagram: async (c, id) => {
    const r = await metaGraph(id, { token: c.accessToken!, params: { fields: "like_count,comments_count" } });
    const more = await metaGraph(`${id}/insights`, { token: c.accessToken!, params: { metric: "views,shares" } }).catch(() => ({ data: [] }));
    const of = (n: string) => count((more.data as Array<{ name: string; values?: Array<{ value: number }> }>).find((m) => m.name === n)?.values?.[0]?.value);
    return { likes: count(r.like_count), comments: count(r.comments_count), views: of("views"), shares: of("shares") };
  },
  facebook: async (c, id) => {
    const r = await metaGraph(id, { token: c.accessToken!, params: { fields: "likes.summary(true).limit(0),comments.summary(true).limit(0)" } });
    const total = (v: unknown) => count((v as { summary?: { total_count?: number } } | undefined)?.summary?.total_count);
    return { likes: total(r.likes), comments: total(r.comments) };
  },
  youtube: async (c, id) => {
    const r = await call<{ items?: Array<{ statistics?: Record<string, string> }> }>("YouTube", `${YT}/videos?part=statistics&id=${encodeURIComponent(id)}`, { headers: bearer(c) });
    const s = r.items?.[0]?.statistics ?? {};
    return { views: count(s.viewCount), likes: count(s.likeCount), comments: count(s.commentCount) };
  },
  x: async (c, id) => {
    const r = await call<{ data?: { public_metrics?: Record<string, number> } }>("X", `https://api.twitter.com/2/tweets/${id}?tweet.fields=public_metrics`, { headers: bearer(c) });
    const m = r.data?.public_metrics ?? {};
    return { views: count(m.impression_count), likes: count(m.like_count), comments: count(m.reply_count), shares: count(m.retweet_count) };
  },
  threads: async (c, id) => {
    const r = await call<{ data?: Array<{ name: string; values?: Array<{ value: number }> }> }>("Threads", `${THREADS_API}/${id}/insights?${new URLSearchParams({ metric: "views,likes,replies,reposts", access_token: c.accessToken! })}`);
    const of = (n: string) => count(r.data?.find((m) => m.name === n)?.values?.[0]?.value);
    return { views: of("views"), likes: of("likes"), comments: of("replies"), shares: of("reposts") };
  },
  bluesky: async (_c, id) => {
    const r = await call<{ posts?: Array<{ likeCount?: number; replyCount?: number; repostCount?: number }> }>("Bluesky", `https://public.api.bsky.app/xrpc/app.bsky.feed.getPosts?uris=${encodeURIComponent(id)}`);
    const p = r.posts?.[0];
    return { likes: count(p?.likeCount), comments: count(p?.replyCount), shares: count(p?.repostCount) };
  },
};

const REPLY: Partial<Record<ChannelId, (c: Conn, commentId: string, message: string) => Promise<unknown>>> = {
  instagram: (c, id, message) => metaGraph(`${id}/replies`, { method: "POST", token: c.accessToken!, params: { message } }),
  facebook: (c, id, message) => metaGraph(`${id}/comments`, { method: "POST", token: c.accessToken!, params: { message } }),
  youtube: (c, id, textOriginal) => call("YouTube", `${YT}/comments?part=snippet`, json({ snippet: { parentId: id, textOriginal } }, bearer(c))),
};

const TABLES = { remove: REMOVE, edit: EDIT, numbers: NUMBERS, reply: REPLY };

/** Whether this account can do it here. Accounts linked through the connector cannot. */
export function canDo(action: keyof typeof TABLES, channel: ChannelId, conn: { externalId?: string; accessToken?: string } | undefined): boolean {
  return Boolean(conn?.accessToken && TABLES[action][channel] && !isUploadPostConnection(conn));
}

function live(channel: ChannelId, action: keyof typeof TABLES, conn: Conn): void {
  if (!canDo(action, channel, conn)) throw new Error("This network does not allow that from here. Do it in its own app.");
  if (DRIVER !== "live") throw new Error("Publishing is switched off on this copy of the dashboard.");
  if (!conn.accessToken && channel !== "bluesky") throw new Error("Connect this account again first.");
}

export async function removePost(channel: ChannelId, conn: Conn, id: string): Promise<void> {
  live(channel, "remove", conn);
  await REMOVE[channel]!(conn, id);
}
export async function editPost(channel: ChannelId, conn: Conn, id: string, text: string, hasMedia: boolean): Promise<void> {
  live(channel, "edit", conn);
  await EDIT[channel]!(conn, id, text, hasMedia);
}
export async function readNumbers(channel: ChannelId, conn: Conn, id: string): Promise<PostEngagement> {
  live(channel, "numbers", conn);
  return { ...(await NUMBERS[channel]!(conn, id)), at: new Date().toISOString() };
}
export async function replyToComment(channel: ChannelId, conn: Conn, commentId: string, text: string): Promise<void> {
  live(channel, "reply", conn);
  await REPLY[channel]!(conn, commentId, text);
}
