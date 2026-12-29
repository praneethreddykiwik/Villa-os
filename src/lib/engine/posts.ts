import { isSampleAccount } from "../sample";
import { uid } from "../ids";
import { adapterFor } from "../platforms/registry";
import type { Database, Post, PostFormat, PostOptions, PostTarget } from "../types";

/** Creating and changing posts, separate from the routes so it can be tested. */

export interface PostInput {
  caption?: string;
  hashtags?: string[];
  mediaIds?: string[];
  connectionIds?: string[];
  format?: PostFormat;
  scheduledAt?: string;
  perChannelCaptions?: Record<string, string>;
  firstComment?: string;
  options?: PostOptions;
  status?: Post["status"];
}

/** States a person may choose. Everything else is set by the publisher. */
const CHOOSABLE: Post["status"][] = ["draft", "needs_approval", "scheduled"];

/** The nearest thing each network has to what was asked for. */
export function formatFor(channel: string, wanted: PostFormat, media: number): PostFormat {
  const formats = adapterFor(channel as PostTarget["channel"])?.capabilities.formats ?? [];
  if (media === 0) return formats.includes("text") ? "text" : wanted === "text" ? "feed" : wanted;
  if (formats.includes(wanted) && wanted !== "text") return wanted;
  if (wanted === "reel" || wanted === "short") return formats.find((f) => f === "short" || f === "reel") ?? "feed";
  if (media > 1 && formats.includes("carousel")) return "carousel";
  return formats.includes("feed") ? "feed" : wanted;
}

const clean = (list: unknown, max: number): string[] =>
  Array.isArray(list) ? [...new Set(list.filter((x): x is string => typeof x === "string").map((x) => x.trim()).filter(Boolean))].slice(0, max) : [];

function cleanOptions(o: PostOptions | undefined): PostOptions | undefined {
  if (!o || typeof o !== "object") return undefined;
  const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);
  const out: PostOptions = {
    title: text(o.title, 100),
    altText: text(o.altText, 1000),
    link: text(o.link, 2000),
    collaborators: clean(o.collaborators, 3),
    coverSec: Number(o.coverSec) > 0 ? Number(o.coverSec) : undefined,
  };
  if (!out.collaborators?.length) delete out.collaborators;
  for (const key of Object.keys(out) as Array<keyof PostOptions>) if (out[key] === undefined) delete out[key];
  return Object.keys(out).length ? out : undefined;
}

export type Built = { ok: true; post: Post } | { ok: false; errors: string[] };

/**
 * Check a post against the rules of every account it is going to, and build it.
 * Pass `previous` to change an existing post; accounts it already went out on
 * are kept exactly as they are.
 */
export function buildPost(db: Database, brandId: string, input: PostInput, author: string, previous?: Post): Built {
  const errors: string[] = [];
  const status = input.status ?? "scheduled";
  if (!CHOOSABLE.includes(status)) errors.push("Choose draft, approval or schedule.");

  const caption = typeof input.caption === "string" ? input.caption.trim() : "";
  const hashtags = clean(input.hashtags, 60).map((h) => h.replace(/^#+/, "").replace(/\s+/g, "")).filter(Boolean);
  const mediaIds = clean(input.mediaIds, 20);
  const connectionIds = clean(input.connectionIds, 50);
  const options = cleanOptions(input.options);
  if (options?.link && !/^https?:\/\/[^\s]+\.[^\s]+/i.test(options.link)) errors.push("The link must be a full web address starting with https://");

  const media = mediaIds.map((id) => db.media.find((m) => m.id === id && m.brandId === brandId));
  if (media.some((m) => !m)) errors.push("One of the photos or videos is no longer in the library. Pick it again.");
  const connections = connectionIds.map((id) => db.connections.find((c) => c.id === id && c.brandId === brandId));
  if (connections.some((c) => !c)) errors.push("One of the accounts is no longer connected. Pick the accounts again.");

  let scheduledAt: string | undefined;
  if (input.scheduledAt) {
    const when = new Date(input.scheduledAt);
    if (Number.isNaN(when.getTime())) errors.push("That date and time could not be read.");
    else scheduledAt = when.toISOString();
  }
  if (status !== "draft") {
    if (!connectionIds.length) errors.push("Choose at least one account.");
    if (!scheduledAt) errors.push("Choose when it should go out.");
  }
  if (!caption && !mediaIds.length) errors.push("Write something or add a photo or video.");
  if (errors.length) return { ok: false, errors };

  const sent = (previous?.targets ?? []).filter((t) => t.externalId || t.sendingSince);
  const targets: PostTarget[] = [...sent];
  for (const c of connections) {
    if (!c || sent.some((t) => t.connectionId === c.id)) continue;
    if (isSampleAccount(c) && status !== "draft") {
      errors.push("That is a sample account. Connect the real one to schedule posts.");
      continue;
    }
    const adapter = adapterFor(c.channel);
    if (!adapter || c.channel === "whatsapp") {
      errors.push("Posts cannot be published to that account.");
      continue;
    }
    const format = formatFor(c.channel, input.format ?? "feed", mediaIds.length);
    const own = input.perChannelCaptions?.[c.id]?.trim();
    const firstComment = adapter.capabilities.supportsFirstComment && format !== "story" ? input.firstComment?.trim() || undefined : undefined;
    if (status !== "draft") {
      errors.push(
        ...adapter.validate({
          format, caption: own || caption, hashtags, firstComment, options,
          mediaUrls: media.map((m) => `/media/${m!.id}.${m!.kind === "video" ? "mp4" : "jpg"}`),
          media: media.map((m) => ({ kind: m!.kind, width: m!.width, height: m!.height, durationSec: m!.durationSec })),
        }),
      );
    }
    targets.push({ connectionId: c.id, channel: c.channel, format, caption: own || undefined, status, attempts: 0, firstComment, options });
  }
  if (errors.length) return { ok: false, errors: [...new Set(errors)] };

  const now = new Date().toISOString();
  return {
    ok: true,
    post: {
      ...(previous ?? { id: uid("post"), brandId, autoScheduled: false, approvals: [], createdBy: author, createdAt: now }),
      status, caption, hashtags, mediaIds, targets, scheduledAt, updatedAt: now,
    },
  };
}

/** Still on its way to a network, so its content must not change underneath it. */
export const isSending = (p: Post) => p.targets.some((t) => t.sendingSince);

export function approve(post: Post, by: string, decision: "approved" | "changes_requested", note?: string): void {
  const at = new Date().toISOString();
  post.approvals.push({ by, at, decision, ...(note?.trim() ? { note: note.trim().slice(0, 500) } : {}) });
  post.status = decision === "approved" ? "scheduled" : "draft";
  for (const t of post.targets) if (!t.externalId) t.status = post.status;
  post.updatedAt = at;
}

/** Give failed accounts a fresh start; accounts that worked are left alone. */
export function requeue(post: Post, when = new Date()): number {
  let n = 0;
  for (const t of post.targets) {
    if (t.externalId || t.status === "published") continue;
    Object.assign(t, { status: "scheduled", attempts: 0, error: undefined, sendingSince: undefined, nextAttemptAt: undefined, scheduledAt: undefined });
    n += 1;
  }
  if (n) {
    post.status = "scheduled";
    post.scheduledAt = when.toISOString();
    post.updatedAt = new Date().toISOString();
  }
  return n;
}

export function reschedule(post: Post, iso: string): void {
  post.scheduledAt = iso;
  for (const t of post.targets) {
    if (t.externalId) continue;
    t.scheduledAt = undefined;
    t.nextAttemptAt = undefined;
  }
  post.updatedAt = new Date().toISOString();
}
