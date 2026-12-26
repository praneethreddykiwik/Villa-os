import {
  DRIVER, VIDEO_URL, baseValidate, fullText, mockPublish,
  type PlatformAdapter, type PlatformCapabilities, type PublishRequest, type PublishResult,
} from "./types";
import { call, download, json, transient, transientCreate } from "./http";

/** Threads, Pinterest, Telegram, Bluesky and Discord, each on its own official API. */

const wait = () => new Promise((r) => setTimeout(r, Number(process.env.PUBLISH_POLL_MS ?? 3000)));
const fail = (e: unknown, retryable = transient(e)): PublishResult => ({ ok: false, error: (e as Error).message, retryable });

function adapter(
  a: Pick<PlatformAdapter, "channel" | "label" | "color"> & {
    capabilities: Partial<PlatformCapabilities> & Pick<PlatformCapabilities, "formats" | "captionLimit" | "maxMedia">;
    perDay: number;
    send: (req: PublishRequest) => Promise<PublishResult>;
    check?: (req: Omit<PublishRequest, "connection">) => string[];
  },
): PlatformAdapter {
  const capabilities: PlatformCapabilities = {
    hashtagLimit: 30, supportsStories: false, supportsFirstComment: false, supportsNativeScheduling: false,
    supportsStickers: false, videoMaxSec: {}, aspectRatios: {}, ...a.capabilities,
  };
  return {
    channel: a.channel, label: a.label, color: a.color, capabilities,
    validate: (req) => [...baseValidate(req, capabilities, a.label), ...(a.check?.(req) ?? [])],
    publish: async (req) => {
      if (DRIVER === "mock") return mockPublish(a.channel, req);
      if (!req.connection.accessToken) return { ok: false, error: `${a.label} needs to be connected again.`, retryable: false };
      return a.send(req);
    },
    rateLimit: async () => ({ used: 0, quota: a.perDay, windowHours: 24 }),
  };
}

/* ----------------------------------------------------------------- Threads */

export const THREADS_API = "https://graph.threads.net/v1.0";

async function threadsSend(req: PublishRequest): Promise<PublishResult> {
  const token = req.connection.accessToken!;
  const post = <T>(path: string, params: Record<string, string>) =>
    call<T>("Threads", `${THREADS_API}/${path}`, { method: "POST", body: new URLSearchParams({ ...params, access_token: token }) });
  const user = req.connection.externalId;
  const text = fullText(req);
  const item = (url: string): Record<string, string> =>
    VIDEO_URL.test(url) ? { media_type: "VIDEO", video_url: url } : { media_type: "IMAGE", image_url: url, ...(req.options?.altText ? { alt_text: req.options.altText } : {}) };

  const ready = async (id: string) => {
    for (let i = 0; i < 40; i++) {
      const s = await call<{ status?: string; error_message?: string }>("Threads", `${THREADS_API}/${id}?${new URLSearchParams({ fields: "status,error_message", access_token: token })}`);
      if (s.status === "FINISHED") return null;
      if (s.status === "ERROR" || s.status === "EXPIRED") return s.error_message ?? "Threads refused the file.";
      await wait();
    }
    return "still processing";
  };
  const publish = async (params: Record<string, string>) => {
    const box = await post<{ id: string }>(`${user}/threads`, params);
    const problem = await ready(box.id);
    if (problem) throw Object.assign(new Error(`Threads: ${problem}`), { status: problem === "still processing" ? 503 : 400 });
    return box.id;
  };

  let creation: string;
  try {
    if (req.mediaUrls.length > 1) {
      const children: string[] = [];
      for (const url of req.mediaUrls) children.push(await publish({ ...item(url), is_carousel_item: "true" }));
      creation = await publish({ media_type: "CAROUSEL", children: children.join(","), text });
    } else if (req.mediaUrls.length) creation = await publish({ ...item(req.mediaUrls[0]), text });
    else creation = await publish({ media_type: "TEXT", text, ...(req.options?.link ? { link_attachment: req.options.link } : {}) });
  } catch (e) {
    return fail(e);
  }
  try {
    const out = await post<{ id: string }>(`${user}/threads_publish`, { creation_id: creation });
    if (req.firstComment) {
      await publish({ media_type: "TEXT", text: req.firstComment, reply_to_id: out.id })
        .then((id) => post(`${user}/threads_publish`, { creation_id: id }))
        .catch(() => {});
    }
    const info = await call<{ permalink?: string }>("Threads", `${THREADS_API}/${out.id}?${new URLSearchParams({ fields: "permalink", access_token: token })}`).catch(() => ({ permalink: undefined }));
    return { ok: true, externalId: out.id, permalink: info.permalink };
  } catch (e) {
    return fail(e, transientCreate(e));
  }
}

export const threads = adapter({
  channel: "threads", label: "Threads", color: "#4B5563", perDay: 250, send: threadsSend,
  capabilities: { formats: ["feed", "text", "carousel"], captionLimit: 500, maxMedia: 20, hashtagLimit: 1, supportsFirstComment: true, videoMaxSec: { feed: 300, carousel: 300 } },
  check: (r) => (r.format === "carousel" && r.mediaUrls.length < 2 ? ["A carousel needs at least 2 items."] : []),
});

/* --------------------------------------------------------------- Pinterest */

export const PINTEREST_API = "https://api.pinterest.com/v5";

async function pinterestSend(req: PublishRequest): Promise<PublishResult> {
  const url = req.mediaUrls[0];
  try {
    const pin = await call<{ id: string }>("Pinterest", `${PINTEREST_API}/pins`, json({
      board_id: req.connection.externalId,
      title: (req.options?.title || req.caption.split("\n")[0]).slice(0, 100),
      description: fullText(req),
      ...(req.options?.link ? { link: req.options.link } : {}),
      ...(req.options?.altText ? { alt_text: req.options.altText } : {}),
      media_source: req.mediaUrls.length > 1
        ? { source_type: "multiple_image_urls", items: req.mediaUrls.map((u) => ({ url: u })) }
        : { source_type: "image_url", url },
    }, { Authorization: `Bearer ${req.connection.accessToken}` }));
    return { ok: true, externalId: pin.id, permalink: `https://www.pinterest.com/pin/${pin.id}/` };
  } catch (e) {
    return fail(e, transientCreate(e));
  }
}

export const pinterest = adapter({
  channel: "pinterest", label: "Pinterest", color: "#E60023", perDay: 100, send: pinterestSend,
  capabilities: { formats: ["feed", "carousel"], captionLimit: 800, maxMedia: 5, aspectRatios: { feed: ["4:5", "1:1"] } },
  check: (r) => (r.mediaUrls.some((u) => VIDEO_URL.test(u)) ? ["Pinterest posts from here are photos only."] : []),
});

/* ---------------------------------------------------------------- Telegram */

export const telegramApi = (token: string, method: string) => `https://api.telegram.org/bot${token}/${method}`;
type TgMessage = { message_id: number; chat: { id: number; username?: string } };

async function telegramSend(req: PublishRequest): Promise<PublishResult> {
  const token = req.connection.accessToken!;
  const chat_id = req.connection.externalId;
  const text = fullText(req);
  const send = <T>(method: string, body: Record<string, unknown>) =>
    call<{ result: T }>("Telegram", telegramApi(token, method), json({ chat_id, ...body })).then((r) => r.result);
  try {
    let sent: TgMessage[];
    if (!req.mediaUrls.length) sent = [await send<TgMessage>("sendMessage", { text })];
    else if (req.mediaUrls.length === 1) {
      const [url] = req.mediaUrls;
      sent = [VIDEO_URL.test(url) ? await send<TgMessage>("sendVideo", { video: url, caption: text }) : await send<TgMessage>("sendPhoto", { photo: url, caption: text })];
    } else {
      sent = await send<TgMessage[]>("sendMediaGroup", {
        media: req.mediaUrls.map((media, i) => ({ type: VIDEO_URL.test(media) ? "video" : "photo", media, ...(i === 0 ? { caption: text } : {}) })),
      });
    }
    const [m] = sent;
    return {
      ok: true,
      externalId: sent.map((x) => x.message_id).join(","),
      permalink: m.chat.username ? `https://t.me/${m.chat.username}/${m.message_id}` : undefined,
    };
  } catch (e) {
    return fail(e, transientCreate(e));
  }
}

export const telegram = adapter({
  channel: "telegram", label: "Telegram", color: "#229ED9", perDay: 1000, send: telegramSend,
  capabilities: { formats: ["text", "feed", "carousel"], captionLimit: 4096, maxMedia: 10 },
  check: (r) => (r.mediaUrls.length && fullText(r).length > 1024 ? ["Telegram allows 1024 characters when a photo or video is attached."] : []),
});

/* ----------------------------------------------------------------- Discord */

async function discordSend(req: PublishRequest): Promise<PublishResult> {
  try {
    const form = new FormData();
    form.set("payload_json", JSON.stringify({ content: fullText(req), allowed_mentions: { parse: [] } }));
    let total = 0;
    for (const [i, url] of req.mediaUrls.entries()) {
      const { bytes, type } = await download(url);
      total += bytes.byteLength;
      if (total > 10 * 1024 * 1024) return { ok: false, error: "Discord accepts up to 10 MB of files in one message.", retryable: false };
      form.set(`files[${i}]`, new Blob([new Uint8Array(bytes)], { type }), `media-${i + 1}.${VIDEO_URL.test(url) ? "mp4" : "jpg"}`);
    }
    const m = await call<{ id: string; channel_id: string }>("Discord", `${req.connection.accessToken}?wait=true`, { method: "POST", body: form });
    return { ok: true, externalId: m.id };
  } catch (e) {
    return fail(e, transientCreate(e));
  }
}

export const discord = adapter({
  channel: "discord", label: "Discord", color: "#5865F2", perDay: 1000, send: discordSend,
  capabilities: { formats: ["text", "feed", "carousel"], captionLimit: 2000, maxMedia: 10 },
});

/* ----------------------------------------------------------------- Bluesky */

export const BSKY_API = "https://bsky.social/xrpc";
export type BskySession = { did: string; handle: string; accessJwt: string };

export const bskyLogin = (identifier: string, password: string) =>
  call<BskySession>("Bluesky", `${BSKY_API}/com.atproto.server.createSession`, json({ identifier, password }));

/** Links and hashtags only become clickable when their byte positions are listed. */
export function bskyFacets(text: string): unknown[] {
  const at = (i: number) => Buffer.byteLength(text.slice(0, i));
  const out: unknown[] = [];
  for (const m of text.matchAll(/https?:\/\/[^\s)]+/g)) {
    out.push({ index: { byteStart: at(m.index), byteEnd: at(m.index + m[0].length) }, features: [{ $type: "app.bsky.richtext.facet#link", uri: m[0] }] });
  }
  for (const m of text.matchAll(/(?<=^|\s)#([\p{L}\p{N}_]+)/gu)) {
    out.push({ index: { byteStart: at(m.index), byteEnd: at(m.index + m[0].length) }, features: [{ $type: "app.bsky.richtext.facet#tag", tag: m[1] }] });
  }
  return out;
}

async function smallJpeg(bytes: Buffer, max: number): Promise<{ bytes: Buffer; width: number; height: number }> {
  const sharp = (await import("sharp")).default;
  for (const [width, quality] of [[2000, 85], [1600, 78], [1200, 70], [900, 60]] as const) {
    const out = await sharp(bytes).rotate().resize({ width, height: width, fit: "inside", withoutEnlargement: true }).jpeg({ quality }).toBuffer({ resolveWithObject: true });
    if (out.data.byteLength <= max) return { bytes: out.data, width: out.info.width, height: out.info.height };
  }
  throw Object.assign(new Error("Bluesky: the photo is too large even after shrinking it."), { status: 400 });
}

async function bskySend(req: PublishRequest): Promise<PublishResult> {
  const text = fullText(req);
  let s: BskySession;
  let record: Record<string, unknown>;
  try {
    s = await bskyLogin(req.connection.externalId, req.connection.accessToken!);
    const images = [];
    for (const url of req.mediaUrls) {
      const img = await smallJpeg((await download(url)).bytes, 950_000);
      const up = await call<{ blob: unknown }>("Bluesky", `${BSKY_API}/com.atproto.repo.uploadBlob`, {
        method: "POST", headers: { Authorization: `Bearer ${s.accessJwt}`, "content-type": "image/jpeg" }, body: new Uint8Array(img.bytes),
      });
      images.push({ image: up.blob, alt: req.options?.altText ?? "", aspectRatio: { width: img.width, height: img.height } });
    }
    record = {
      $type: "app.bsky.feed.post", text, createdAt: new Date().toISOString(), facets: bskyFacets(text),
      ...(images.length ? { embed: { $type: "app.bsky.embed.images", images } } : {}),
    };
  } catch (e) {
    return fail(e);
  }
  const create = (r: unknown) =>
    call<{ uri: string; cid: string }>("Bluesky", `${BSKY_API}/com.atproto.repo.createRecord`, json({ repo: s.did, collection: "app.bsky.feed.post", record: r }, { Authorization: `Bearer ${s.accessJwt}` }));
  try {
    const out = await create(record);
    if (req.firstComment) {
      const ref = { uri: out.uri, cid: out.cid };
      await create({ $type: "app.bsky.feed.post", text: req.firstComment.slice(0, 300), createdAt: new Date().toISOString(), facets: bskyFacets(req.firstComment), reply: { root: ref, parent: ref } }).catch(() => {});
    }
    return { ok: true, externalId: out.uri, permalink: `https://bsky.app/profile/${s.handle}/post/${out.uri.split("/").pop()}` };
  } catch (e) {
    return fail(e, transientCreate(e));
  }
}

export const bluesky = adapter({
  channel: "bluesky", label: "Bluesky", color: "#0085FF", perDay: 500, send: bskySend,
  capabilities: { formats: ["text", "feed", "carousel"], captionLimit: 300, maxMedia: 4, supportsFirstComment: true },
  check: (r) => (r.mediaUrls.some((u) => VIDEO_URL.test(u)) ? ["Bluesky posts from here are text and photos only."] : []),
});
