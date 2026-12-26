import {
  DRIVER,
  VIDEO_URL,
  baseValidate,
  fullText,
  graphVersion,
  mockPublish,
  type PlatformAdapter,
  type PublishRequest,
  type PublishResult,
  type RateLimitStatus,
} from "./types";

const GRAPH = "https://graph.facebook.com";

async function graph(
  pathname: string,
  init: { method?: "GET" | "POST"; token: string; params?: Record<string, string> },
): Promise<Record<string, unknown>> {
  const url = new URL(`${GRAPH}/${graphVersion()}/${pathname}`);
  const body = new URLSearchParams({ access_token: init.token, ...(init.params ?? {}) });
  const res =
    init.method === "POST"
      ? await fetch(url, { method: "POST", body })
      : await fetch(`${url}?${body}`);
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const err = json.error as { message?: string; code?: number } | undefined;
    throw Object.assign(new Error(err?.message ?? `Graph ${res.status}`), {
      status: res.status,
      code: err?.code,
    });
  }
  return json;
}

/** How long to wait between checks on a file the network is processing. */
const POLL_MS = () => Number(process.env.PUBLISH_POLL_MS ?? 3000);

/** 429 / 5xx / transient Graph codes are worth another attempt; 400s are not. */
function isRetryable(e: unknown): boolean {
  const err = e as { status?: number; code?: number };
  if (err.status === 429 || (err.status ?? 0) >= 500) return true;
  // 4 = app rate limit, 17 = user rate limit, 2 = temporary Graph outage,
  // 9007 = media still transcoding.
  return [4, 17, 2, 9007].includes(err.code ?? -1);
}

/**
 * The same question for the call that makes the post public. An outage there may
 * have struck after the post went out, so only a clear "not now" is repeated.
 */
function createRetryable(e: unknown): boolean {
  const err = e as { status?: number; code?: number };
  return err.status === 429 || [4, 17, 9007].includes(err.code ?? -1);
}

/**
 * Instagram publishing is always two calls:
 *   1. POST /{ig-user-id}/media          -> returns a container id
 *   2. POST /{ig-user-id}/media_publish  -> publishes that container
 * Video containers are asynchronous, so between the two we poll
 * GET /{container-id}?fields=status_code until it reports FINISHED.
 */
async function igPublish(req: PublishRequest): Promise<PublishResult> {
  const token = req.connection.accessToken!;
  const igUser = req.connection.externalId;
  const caption = fullText(req);
  const alt = req.options?.altText?.trim();
  const collaborators = (req.options?.collaborators ?? []).map((c) => c.replace(/^@/, "").trim()).filter(Boolean).slice(0, 3);
  const invite: Record<string, string> = collaborators.length ? { collaborators: JSON.stringify(collaborators) } : {};

  // Once this is set the post is live. Nothing after it may report a failure,
  // or the queue would post the same thing a second time.
  let externalId = "";
  let going = false;
  try {
    let containerId: string;

    if (req.format === "carousel") {
      // Children are created unpublished, then wrapped in a CAROUSEL container.
      const children: string[] = [];
      for (const url of req.mediaUrls) {
        const isVideo = VIDEO_URL.test(url);
        const child = await graph(`${igUser}/media`, {
          method: "POST",
          token,
          params: {
            is_carousel_item: "true",
            ...(isVideo ? { media_type: "VIDEO", video_url: url } : { image_url: url, ...(alt ? { alt_text: alt } : {}) }),
          },
        });
        children.push(String(child.id));
      }
      const container = await graph(`${igUser}/media`, {
        method: "POST",
        token,
        params: { media_type: "CAROUSEL", children: children.join(","), caption, ...invite },
      });
      containerId = String(container.id);
    } else {
      const mediaType =
        // A single video in the feed is a reel: Instagram has no other kind.
        req.format === "story" ? "STORIES" : req.format === "reel" || VIDEO_URL.test(req.mediaUrls[0]) ? "REELS" : undefined;
      const url = req.mediaUrls[0];
      const isVideo = VIDEO_URL.test(url);
      const container = await graph(`${igUser}/media`, {
        method: "POST",
        token,
        params: {
          ...(mediaType ? { media_type: mediaType } : {}),
          ...(isVideo ? { video_url: url } : { image_url: url, ...(alt && req.format !== "story" ? { alt_text: alt } : {}) }),
          // Stories carry no caption; everything else does.
          ...(req.format === "story" ? {} : { caption, ...invite }),
          ...(req.format === "reel" && req.options?.coverSec ? { thumb_offset: String(Math.round(req.options.coverSec * 1000)) } : {}),
        },
      });
      containerId = String(container.id);
    }

    // Poll the container. Video transcode is typically 5–60s.
    let ready = false;
    for (let i = 0; i < 40; i++) {
      const status = await graph(containerId, { token, params: { fields: "status_code,status" } });
      if (status.status_code === "FINISHED") {
        ready = true;
        break;
      }
      if (status.status_code === "ERROR") {
        return { ok: false, error: `IG container error: ${String(status.status)}`, retryable: false };
      }
      await new Promise((r) => setTimeout(r, POLL_MS()));
    }
    if (!ready) return { ok: false, error: "Instagram is still processing the video.", retryable: true };

    going = true;
    const published = await graph(`${igUser}/media_publish`, {
      method: "POST",
      token,
      params: { creation_id: containerId },
    });
    externalId = String(published.id);

    if (req.firstComment && req.format !== "story") {
      await graph(`${externalId}/comments`, {
        method: "POST",
        token,
        params: { message: req.firstComment },
      }).catch(() => {});
    }

    const detail = await graph(externalId, { token, params: { fields: "permalink" } }).catch(() => ({}) as Record<string, unknown>);
    return { ok: true, externalId, permalink: detail.permalink ? String(detail.permalink) : undefined };
  } catch (e) {
    return { ok: false, error: (e as Error).message, retryable: going ? createRetryable(e) : isRetryable(e) };
  }
}

/**
 * Ask Instagram how much publishing quota is left rather than hardcoding a number.
 * Meta's own docs quote conflicting caps (25 / 50 / 100 per rolling 24h depending
 * on where you read), and the cap differs per account — so the only correct source
 * is the account's own content_publishing_limit edge.
 */
async function igRateLimit(connection: PublishRequest["connection"]): Promise<RateLimitStatus> {
  // Without a live token there is no usage to report, so it reads zero rather
  // than a made-up count — the cap is real, the consumption would not be.
  if (DRIVER === "mock") return { used: 0, quota: 50, windowHours: 24 };
  try {
    const res = await graph(`${connection.externalId}/content_publishing_limit`, {
      token: connection.accessToken!,
      params: { fields: "config,quota_usage" },
    });
    const row = (res.data as Array<Record<string, unknown>>)?.[0] ?? {};
    const config = (row.config ?? {}) as { quota_total?: number; quota_duration?: number };
    return {
      used: Number(row.quota_usage ?? 0),
      quota: Number(config.quota_total ?? 50),
      windowHours: Math.round(Number(config.quota_duration ?? 86400) / 3600),
    };
  } catch {
    return { used: 0, quota: 50, windowHours: 24 };
  }
}

export const instagram: PlatformAdapter = {
  channel: "instagram",
  label: "Instagram",
  color: "#E1306C",
  capabilities: {
    formats: ["feed", "reel", "story", "carousel"],
    captionLimit: 2200,
    hashtagLimit: 30,
    maxMedia: 10,
    supportsStories: true,
    supportsFirstComment: true,
    // IG has no native scheduling via the Graph API — our own queue holds the post.
    supportsNativeScheduling: false,
    supportsStickers: true,
    videoMaxSec: { reel: 900, story: 60, feed: 60 },
    aspectRatios: { reel: ["9:16"], story: ["9:16"], feed: ["1:1", "4:5"], carousel: ["1:1", "4:5"] },
  },
  validate(req) {
    const errors = baseValidate(req, instagram.capabilities, "Instagram");
    if (req.format === "story" && req.mediaUrls.length > 1) {
      errors.push("An Instagram story is one media item — split it into a sequence.");
    }
    if (req.format === "carousel" && req.mediaUrls.length < 2) {
      errors.push("A carousel needs at least 2 items.");
    }
    const first = req.media?.[0];
    if (req.format === "feed" && first?.kind === "image" && first.width && first.height) {
      const ratio = first.width / first.height;
      if (ratio < 0.795 || ratio > 1.92) {
        errors.push("Instagram feed photos must be between tall (4:5) and wide (1.91:1). Crop this one, or post it as a story.");
      }
    }
    return errors;
  },
  publish: async (req) => (DRIVER === "mock" ? mockPublish("instagram", req) : igPublish(req)),
  rateLimit: igRateLimit,
};

/** Reels and video stories: open a session, hand Facebook the file's address, finish. */
async function fbVideoSession(page: string, edge: "video_reels" | "video_stories", token: string, url: string, finish: Record<string, string>) {
  const start = await graph(`${page}/${edge}`, { method: "POST", token, params: { upload_phase: "start" } });
  const videoId = String(start.video_id);
  const res = await fetch(String(start.upload_url), {
    method: "POST",
    headers: { Authorization: `OAuth ${token}`, file_url: url },
  });
  if (!res.ok) throw Object.assign(new Error(`Facebook could not fetch the video (HTTP ${res.status})`), { status: res.status });
  const done = await graph(`${page}/${edge}`, { method: "POST", token, params: { upload_phase: "finish", video_id: videoId, ...finish } });
  return { videoId, postId: done.post_id ? String(done.post_id) : videoId };
}

async function fbPublish(req: PublishRequest): Promise<PublishResult> {
  const token = req.connection.accessToken!;
  const page = req.connection.externalId;
  const message = fullText(req);
  const [first] = req.mediaUrls;
  const isVideo = VIDEO_URL.test(first ?? "");
  const alt: Record<string, string> = req.options?.altText ? { alt_text_custom: req.options.altText } : {};
  const hiddenPhoto = async (url: string) =>
    String((await graph(`${page}/photos`, { method: "POST", token, params: { url, published: "false", ...alt } })).id);

  try {
    let externalId: string;
    let commentOn: string | null = null;

    if (req.format === "story") {
      externalId = isVideo
        ? (await fbVideoSession(page, "video_stories", token, first, {})).postId
        : String((await graph(`${page}/photo_stories`, { method: "POST", token, params: { photo_id: await hiddenPhoto(first) } })).post_id);
    } else if (req.format === "reel") {
      const reel = await fbVideoSession(page, "video_reels", token, first, { video_state: "PUBLISHED", description: message });
      externalId = reel.videoId;
      commentOn = reel.videoId;
    } else if (req.mediaUrls.length > 1) {
      if (req.mediaUrls.some((u) => VIDEO_URL.test(u))) {
        return { ok: false, error: "Facebook does not mix videos into a photo set. Post the video on its own.", retryable: false };
      }
      const params: Record<string, string> = { message };
      for (const [i, url] of req.mediaUrls.entries()) params[`attached_media[${i}]`] = JSON.stringify({ media_fbid: await hiddenPhoto(url) });
      externalId = String((await graph(`${page}/feed`, { method: "POST", token, params })).id);
    } else if (!first) {
      const link: Record<string, string> = req.options?.link ? { link: req.options.link } : {};
      externalId = String((await graph(`${page}/feed`, { method: "POST", token, params: { message, ...link } })).id);
    } else {
      const res = await graph(`${page}/${isVideo ? "videos" : "photos"}`, {
        method: "POST",
        token,
        params: isVideo ? { description: message, file_url: first } : { message, url: first, ...alt },
      });
      externalId = String(res.post_id ?? res.id);
    }

    if (req.firstComment && req.format !== "story") {
      // The post is already live, so a refused comment is not a failed post.
      await graph(`${commentOn ?? externalId}/comments`, { method: "POST", token, params: { message: req.firstComment } }).catch(() => {});
    }
    return {
      ok: true,
      externalId,
      permalink: req.format === "reel" ? `https://www.facebook.com/reel/${externalId}` : `https://www.facebook.com/${externalId}`,
    };
  } catch (e) {
    return { ok: false, error: (e as Error).message, retryable: createRetryable(e) };
  }
}

export const facebook: PlatformAdapter = {
  channel: "facebook",
  label: "Facebook",
  color: "#1877F2",
  capabilities: {
    formats: ["feed", "reel", "story", "carousel", "text"],
    captionLimit: 63206,
    hashtagLimit: 30,
    maxMedia: 10,
    supportsStories: true,
    supportsFirstComment: true,
    supportsNativeScheduling: false,
    supportsStickers: false,
    videoMaxSec: { reel: 90, story: 60, feed: 14400 },
    aspectRatios: { reel: ["9:16"], story: ["9:16"], feed: ["1:1", "4:5", "16:9"] },
  },
  validate(req) {
    const errors = baseValidate(req, facebook.capabilities, "Facebook");
    if (req.format === "text" && !req.caption.trim()) errors.push("Write something for the Facebook post.");
    return errors;
  },
  publish: async (req) => (DRIVER === "mock" ? mockPublish("facebook", req) : fbPublish(req)),
  async rateLimit() {
    return { used: 0, quota: 200, windowHours: 1 };
  },
};

export { graph as metaGraph, isRetryable as metaIsRetryable };
