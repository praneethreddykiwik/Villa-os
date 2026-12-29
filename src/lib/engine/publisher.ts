import { isSampleAccount } from "../sample";
import { mutate, read } from "../db";
import { durableEnabled, flush, hydrate } from "../durable";
import { emit } from "../events/bus";
import { uid } from "../ids";
import { publicMediaUrl, publishSource, reachableUrl } from "../media/publishable";
import { acquireLock } from "../osf/locks";
import { freshConnection } from "../platforms/refresh";
import { adapterFor } from "../platforms/registry";
import { DRIVER, type PublishResult } from "../platforms/types";
import { plainError } from "../plain-error";
import { isUploadPostConnection, publishViaUploadPost } from "../uploadpost/connections";
import type { MediaAsset, Post, PostTarget } from "../types";

export { publicMediaUrl };

/**
 * THE PUBLISH WORKER
 *
 * Called on a tick (cron, or the in-app "Run queue now" button). Everything that
 * makes automated publishing survivable in production lives here:
 *
 *  - Per-target state, not per-post. If Instagram succeeds and TikTok fails, the
 *    post is partially published and only TikTok retries. Re-running the tick can
 *    never double-post to a target that already has an externalId.
 *  - Exponential backoff with a cap, keyed on attempt count on the target.
 *  - Retryable vs. permanent errors come from the adapter, not from string
 *    matching here — a 400 "caption too long" must never be retried forever.
 *  - One run at a time, across every server, and each send is written down
 *    before the network is called. If the server stops halfway, the post is
 *    flagged for a person to check instead of being sent again.
 *  - Rate-limit awareness: before publishing to a channel we ask the adapter for
 *    the account's remaining quota and defer rather than burn an API error.
 */

const MAX_ATTEMPTS = 4;
const BACKOFF_MINUTES = [0, 2, 10, 45];

export interface TickResult {
  checked: number;
  published: number;
  failed: number;
  deferred: number;
  details: Array<{ postId: string; channel: string; ok: boolean; message: string }>;
  /** Another run was already sending. */
  busy?: boolean;
}

function dueTargets(post: Post, now: Date): PostTarget[] {
  const sample = new Set(read().connections.filter(isSampleAccount).map((c) => c.id));
  return post.targets.filter((t) => {
    if (sample.has(t.connectionId)) return false; // a demo post never leaves
    if (t.externalId) return false; // already out
    if (t.status === "published") return false;
    // `failed` is the terminal target state: recordFailure() sets it only for a
    // permanent error or the last attempt, and puts a retryable failure back to
    // "scheduled" instead. Without this line the status was written and then
    // ignored — a 400 "caption too long", or a missing credential, came back on
    // the next tick and burned every remaining attempt against an error that
    // could never succeed, which is exactly what `retryable: false` means not
    // to do. Nothing resets a target to "scheduled" except a retryable failure,
    // so this cannot strand work the queue is still meant to try.
    if (t.status === "failed") return false;
    if (t.attempts >= MAX_ATTEMPTS) return false;
    if (t.nextAttemptAt && Date.parse(t.nextAttemptAt) > now.getTime()) return false;
    return new Date(t.scheduledAt ?? post.scheduledAt ?? 0).getTime() <= now.getTime();
  });
}

/** Hosts stop a run after five minutes; do not start a send that cannot finish. */
const START_BUDGET_MS = 200_000;
/** Longer than any single send, so a claim this old belongs to a run that died. */
const STALE_CLAIM_MS = 10 * 60_000;

const MISSED_AFTER_MS = 24 * 3600_000;

let running = false;

export interface TickOptions {
  now?: Date;
  /** Only this post, e.g. "Publish now". */
  postId?: string;
}

export async function runTick(input: Date | TickOptions = {}): Promise<TickResult> {
  const opts: TickOptions = input instanceof Date ? { now: input } : input;
  const empty: TickResult = { checked: 0, published: 0, failed: 0, deferred: 0, details: [] };
  if (running) return { ...empty, busy: true };
  running = true;
  let release: (() => Promise<void>) | null = null;
  try {
    if (durableEnabled()) {
      // Two runs at once would each see the same post as unsent.
      const lock = await acquireLock("publish-queue", { waitMs: 0, ttlSeconds: 330 });
      if (!lock) return { ...empty, busy: true };
      release = lock.release;
      await hydrate({ force: true });
    }
    return await runQueue(opts.now ?? new Date(), opts.postId);
  } finally {
    running = false;
    await release?.();
  }
}

async function runQueue(now: Date, onlyPost?: string): Promise<TickResult> {
  const result: TickResult = { checked: 0, published: 0, failed: 0, deferred: 0, details: [] };
  const started = Date.now();

  const candidates = read().posts.filter(
    (p) => (!onlyPost || p.id === onlyPost) && ["scheduled", "approved", "publishing", "failed"].includes(p.status) && p.scheduledAt,
  );

  for (const post of candidates) {
    for (const target of dueTargets(post, now)) {
      if (Date.now() - started > START_BUDGET_MS) return result;
      result.checked += 1;
      const label = adapterFor(target.channel)?.label ?? target.channel;
      const note = (ok: boolean, message: string) => result.details.push({ postId: post.id, channel: target.channel, ok, message });

      if (target.sendingSince) {
        if (Date.now() - Date.parse(target.sendingSince) < STALE_CLAIM_MS) continue;
        const message = `Sending to ${label} was interrupted, so it may already be live. Look at the account first, then press Try again if it is not there.`;
        recordFailure(post.id, target.connectionId, message, false);
        result.failed += 1;
        note(false, message);
        continue;
      }

      // Nobody expects last week's post to appear today because the server was
      // off, or because an old copy of the data came back.
      const due = Date.parse(target.scheduledAt ?? post.scheduledAt ?? "");
      if (!onlyPost && now.getTime() - due > MISSED_AFTER_MS) {
        const message = "This missed its time by more than a day, so it was not sent. Press Try again to send it now, or pick a new time.";
        recordFailure(post.id, target.connectionId, message, false);
        result.failed += 1;
        note(false, message);
        continue;
      }

      const step = await prepare(post, target);
      if (step.kind === "defer") {
        recordDefer(post.id, target.connectionId, step.reason);
        result.deferred += 1;
        note(false, step.reason);
        continue;
      }
      let res: PublishResult;
      if (step.kind === "fail") res = { ok: false, error: step.reason, retryable: step.retryable };
      else {
        updateTarget(post.id, target.connectionId, (t) => { t.sendingSince = new Date().toISOString(); });
        if (!(await flush())) {
          updateTarget(post.id, target.connectionId, (t) => { t.sendingSince = undefined; });
          const reason = "The schedule could not be saved just now, so nothing was sent. It will be tried again.";
          recordDefer(post.id, target.connectionId, reason);
          result.deferred += 1;
          note(false, reason);
          continue;
        }
        res = await step.send().catch((e): PublishResult => ({ ok: false, error: (e as Error).message, retryable: false }));
      }

      if (res.ok && res.externalId) {
        recordSuccess(post.id, target.connectionId, res.externalId, res.permalink);
        result.published += 1;
        note(true, res.permalink ?? res.externalId);
      } else {
        // The network's own words go to the server log; people get a sentence.
        if (step.kind === "send") console.error(`[publish] ${target.channel} ${post.id}: ${res.error ?? "no reason given"}`);
        const message = plainError(res.error, label);
        recordFailure(post.id, target.connectionId, message, res.retryable ?? false);
        result.failed += 1;
        note(false, message);
      }
      await flush();
    }
  }
  return result;
}

type Step =
  | { kind: "send"; send: () => Promise<PublishResult> }
  | { kind: "defer"; reason: string }
  | { kind: "fail"; reason: string; retryable: boolean };

/** Everything that can go wrong before the network is called. */
async function prepare(post: Post, target: PostTarget): Promise<Step> {
  const adapter = adapterFor(target.channel);
  const connection = await freshConnection(target.connectionId);
  if (isSampleAccount(connection)) return { kind: "fail", reason: "This is a sample account, so nothing was sent.", retryable: false };
  if (!adapter || !connection) return { kind: "fail", reason: "This account is no longer connected.", retryable: false };
  if (connection.status !== "connected") {
    return { kind: "defer", reason: plainError(connection.lastError ?? `${adapter.label} needs to be connected again.`, adapter.label) };
  }

  const library = read().media;
  const assets = post.mediaIds.map((id) => library.find((m) => m.id === id));
  if (assets.some((m) => !m)) return { kind: "fail", reason: "A photo or video in this post was removed from the library.", retryable: false };

  const account = { id: connection.id, externalId: connection.externalId, accessToken: connection.accessToken, handle: connection.handle };
  const request = {
    connection: account,
    format: target.format,
    caption: target.caption ?? post.caption,
    hashtags: post.hashtags,
    stickers: target.stickers,
    firstComment: target.firstComment,
    options: target.options,
    // No time is passed on: this queue holds the post until it is due, and a
    // network refuses a schedule that has already begun.
  };
  const aspect = adapter.capabilities.aspectRatios[target.format]?.[0];
  let sources: string[];
  try {
    sources = await Promise.all((assets as MediaAsset[]).map((m) => publishSource(m, aspect)));
  } catch (e) {
    return { kind: "fail", reason: (e as Error).message, retryable: true };
  }

  // The connector takes the files themselves, so no public address is needed.
  if (isUploadPostConnection(connection)) {
    // "Publishing off" has to mean off on this path as well.
    if (DRIVER !== "live") return { kind: "fail", reason: "Publishing is switched off on this copy of the dashboard.", retryable: false };
    return { kind: "send", send: () => publishViaUploadPost(target.channel, { ...request, connection: { ...account, accessToken: undefined }, mediaUrls: sources }) };
  }

  // Ask the network, do not guess: the daily limit differs per account.
  const quota = await adapter.rateLimit(account);
  if (quota.used >= quota.quota) {
    return { kind: "defer", reason: `${adapter.label} has reached its limit of ${quota.quota} posts in ${quota.windowHours} hours. This one goes out when there is room.` };
  }

  const mediaUrls: string[] = [];
  for (const src of sources) {
    const url = await reachableUrl(src);
    if (!url) {
      return { kind: "fail", reason: `Cannot publish: ${adapter.label} fetches the file from the internet, and this copy of the dashboard has no public address.`, retryable: false };
    }
    mediaUrls.push(url);
  }
  return { kind: "send", send: () => adapter.publish({ ...request, mediaUrls }) };
}

/** Is anything waiting? Cheap enough to ask on every page view. */
export function hasDuePosts(now = new Date()): boolean {
  return read().posts.some(
    (p) => ["scheduled", "approved", "publishing", "failed"].includes(p.status) && p.scheduledAt && dueTargets(p, now).some((t) => !t.sendingSince),
  );
}

/** Work out the post's status from its accounts. */
export function rollUp(post: Post): void {
  const done = post.targets.length > 0 && post.targets.every((t) => t.status === "published");
  const anyFailed = post.targets.some((t) => t.status === "failed");
  post.status = done ? "published" : anyFailed ? "failed" : "publishing";
  if (done && !post.publishedAt) post.publishedAt = new Date().toISOString();
}

function updateTarget(postId: string, connectionId: string, fn: (t: PostTarget, p: Post) => void): void {
  mutate((db) => {
    const post = db.posts.find((p) => p.id === postId);
    const target = post?.targets.find((t) => t.connectionId === connectionId);
    if (!post || !target) return;
    fn(target, post);

    rollUp(post);
    post.updatedAt = new Date().toISOString();
  });
}

function recordSuccess(postId: string, connectionId: string, externalId: string, permalink?: string): void {
  updateTarget(postId, connectionId, (t, p) => {
    t.status = "published";
    t.sendingSince = undefined;
    t.externalId = externalId;
    t.permalink = permalink;
    t.error = undefined;
    t.attempts += 1;
    logActivity(p.brandId, "publish", `Published to ${t.channel}${permalink ? ` — ${permalink}` : ""}`);
    emit("post.published", { postId, brandId: p.brandId, channel: t.channel, externalId, permalink: permalink ?? null });
  });
}

function recordFailure(postId: string, connectionId: string, error: string, retryable: boolean): void {
  updateTarget(postId, connectionId, (t, p) => {
    t.attempts += 1;
    t.sendingSince = undefined;
    t.error = error;
    // A permanent error, or the last attempt, stops the retry loop for good.
    t.status = !retryable || t.attempts >= MAX_ATTEMPTS ? "failed" : "scheduled";
    // Counted from this try, not from the scheduled time: after an outage the
    // remaining tries would otherwise all be used up back to back.
    const waitMin = BACKOFF_MINUTES[Math.min(t.attempts, BACKOFF_MINUTES.length - 1)];
    t.nextAttemptAt = t.status === "scheduled" ? new Date(Date.now() + waitMin * 60_000).toISOString() : undefined;
    logActivity(
      p.brandId,
      "publish_error",
      `${t.channel} failed (attempt ${t.attempts}/${MAX_ATTEMPTS}): ${error}${t.status === "failed" ? " — giving up" : " — will retry"}`,
    );
    if (t.status === "failed") emit("post.failed", { postId, brandId: p.brandId, channel: t.channel, error });
  });
}

function recordDefer(postId: string, connectionId: string, reason: string): void {
  updateTarget(postId, connectionId, (t, p) => {
    // The same reason every five minutes would bury everything else in the log.
    if (t.error !== reason) logActivity(p.brandId, "publish_deferred", `${t.channel} deferred: ${reason}`);
    t.error = reason;
  });
}

export function logActivity(brandId: string, kind: string, message: string, actor: string = "system"): void {
  mutate((db) => {
    db.activity.unshift({ id: uid("act"), brandId, at: new Date().toISOString(), actor, kind, message });
    db.activity = db.activity.slice(0, 500);
  });
}
