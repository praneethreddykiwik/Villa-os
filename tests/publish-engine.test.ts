import assert from "node:assert/strict";
import test, { after, beforeEach, describe } from "node:test";
import { cleanup, isolate } from "./helpers";

/**
 * The publisher against pretend networks. Nothing here reaches a real account:
 * any address without a scripted answer fails the test.
 */
const dir = isolate("publish-engine");
process.env.PLATFORM_DRIVER = "live";
process.env.PUBLISH_POLL_MS = "1";
process.env.PUBLIC_BASE_URL = "https://media.example.test";
process.env.CRON_SECRET = "clock-secret";
after(() => cleanup(dir));

const db = require("../src/lib/db") as typeof import("../src/lib/db");
const durable = require("../src/lib/durable") as typeof import("../src/lib/durable");
const { runTick } = require("../src/lib/engine/publisher") as typeof import("../src/lib/engine/publisher");
const posts = require("../src/lib/engine/posts") as typeof import("../src/lib/engine/posts");
const { adapterFor } = require("../src/lib/platforms/registry") as typeof import("../src/lib/platforms/registry");
const { linkedinText } = require("../src/lib/platforms/others") as typeof import("../src/lib/platforms/others");
const actions = require("../src/lib/platforms/post-actions") as typeof import("../src/lib/platforms/post-actions");
const { freshConnection } = require("../src/lib/platforms/refresh") as typeof import("../src/lib/platforms/refresh");
const { nextOpenSlot } = require("../src/lib/engine/besttime") as typeof import("../src/lib/engine/besttime");
type Channel = import("../src/lib/types").ChannelId;
type Format = import("../src/lib/types").PostFormat;

type Hit = { url: string; method: string; body: string };
type Answer = Response | Error | ((hit: Hit) => Response | Error);
let hits: Hit[] = [];
let script: Array<[RegExp, Answer]> = [];
const realFetch = globalThis.fetch;
after(() => { globalThis.fetch = realFetch; });

const ok = (body: unknown, init: ResponseInit = {}) => () => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" }, ...init });
const bad = (status: number, body: unknown = { error: { message: "no" } }) => () => new Response(JSON.stringify(body), { status });
const dropped = (code: string) => () => Object.assign(new TypeError("fetch failed"), { cause: { code } });
const count = (re: RegExp) => hits.filter((h) => re.test(`${h.method} ${h.url}`)).length;

async function bodyText(b: unknown): Promise<string> {
  if (!b) return "";
  if (typeof b === "string") return b;
  if (b instanceof URLSearchParams) return b.toString();
  if (b instanceof FormData) return [...b.entries()].map(([k, v]) => `${k}=${typeof v === "string" ? v : "<file>"}`).join("&");
  return "<bytes>";
}

beforeEach(() => {
  durable.useBackendForTests(null);
  db.resetToBootstrap();
  hits = [];
  script = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const hit = { url: String(input), method: init.method ?? "GET", body: await bodyText(init.body) };
    hits.push(hit);
    for (const [re, answer] of script) {
      if (!re.test(`${hit.method} ${hit.url}`)) continue;
      const a = typeof answer === "function" ? answer(hit) : answer;
      if (a instanceof Error) throw a;
      return a;
    }
    throw new Error(`unscripted ${hit.method} ${hit.url}`);
  }) as typeof fetch;
});

const PAST = () => new Date(Date.now() - 60_000).toISOString();

function stage(channel: Channel, format: Format, media: Array<"image" | "video"> = [], extra: Record<string, unknown> = {}) {
  const brandId = db.read().brands[0].id;
  db.mutate((d) => {
    d.connections.push({ id: "c1", brandId, channel, handle: "@demo", externalId: "acct", status: "connected", accessToken: "tok", scopes: [], avatarColor: "#000", followers: 0, connectedAt: PAST() });
    media.forEach((kind, i) => d.media.push({ id: `m${i}`, brandId, kind, src: `/files/${i}.${kind === "video" ? "mp4" : "jpg"}`, width: 1080, height: 1350, renders: {}, createdAt: PAST(), tags: [] }));
    d.posts.push({
      id: "p1", brandId, status: "scheduled", caption: "Hello", hashtags: ["villas"], mediaIds: media.map((_, i) => `m${i}`),
      targets: [{ connectionId: "c1", channel, format, status: "scheduled", attempts: 0, ...extra }],
      scheduledAt: PAST(), autoScheduled: false, approvals: [], createdBy: "t", createdAt: PAST(), updatedAt: PAST(),
    });
  });
  return brandId;
}
const target = () => db.read().posts.find((p) => p.id === "p1")!.targets[0];
const post = () => db.read().posts.find((p) => p.id === "p1")!;

describe("each network receives a real post", () => {
  test("Instagram photo, and a failed first comment does not undo it", async () => {
    stage("instagram", "feed", ["image"], { firstComment: "More inside" });
    script = [
      [/content_publishing_limit/, ok({ data: [{ quota_usage: 1, config: { quota_total: 100 } }] })],
      [/POST .*\/acct\/media$/, ok({ id: "box" })],
      [/GET .*\/box\?/, ok({ status_code: "FINISHED" })],
      [/media_publish/, ok({ id: "ig1" })],
      [/ig1\/comments/, bad(400)],
      [/GET .*\/ig1\?/, ok({ permalink: "https://www.instagram.com/p/x/" })],
    ];
    const r = await runTick();
    assert.equal(r.published, 1, JSON.stringify(r.details));
    assert.equal(target().externalId, "ig1");
    assert.equal(post().status, "published");
    await runTick();
    assert.equal(count(/media_publish/), 1, "a second run sends nothing");
  });

  test("Facebook text post with a link, long after its scheduled minute", async () => {
    stage("facebook", "text", [], { options: { link: "https://example.test/villas" } });
    script = [[/POST .*\/acct\/feed/, ok({ id: "acct_9" })], [/GET .*\/acct_9/, ok({ permalink_url: "https://www.facebook.com/9" })]];
    const r = await runTick();
    assert.equal(r.published, 1, JSON.stringify(r.details));
    const sent = hits.find((h) => /feed/.test(h.url))!;
    assert.match(sent.body, /link=https/);
    assert.doesNotMatch(sent.body, /scheduled_publish_time/, "a past time makes Facebook refuse the post");
  });

  test("Threads, Pinterest, Telegram, Discord and Bluesky", async () => {
    const cases: Array<[Channel, Format, Array<"image">, typeof script, string]> = [
      ["threads", "text", [], [[/POST .*\/acct\/threads$/, ok({ id: "b" })], [/GET .*\/b\?/, ok({ status: "FINISHED" })], [/threads_publish/, ok({ id: "t1" })], [/GET .*\/t1\?/, ok({ permalink: "https://www.threads.net/t1" })]], "t1"],
      ["pinterest", "feed", ["image"], [[/POST .*\/pins$/, ok({ id: "pin1" })]], "pin1"],
      ["telegram", "feed", ["image"], [[/sendPhoto/, ok({ ok: true, result: { message_id: 7, chat: { id: 1, username: "demo" } } })]], "7"],
      ["bluesky", "text", [], [[/createSession/, ok({ did: "did:x", handle: "demo.bsky.social", accessJwt: "j" })], [/createRecord/, ok({ uri: "at://did:x/app.bsky.feed.post/r1", cid: "c" })]], "at://did:x/app.bsky.feed.post/r1"],
    ];
    for (const [channel, format, media, answers, id] of cases) {
      db.resetToBootstrap();
      stage(channel, format, media);
      script = answers;
      const r = await runTick();
      assert.equal(r.published, 1, `${channel}: ${JSON.stringify(r.details)}`);
      assert.equal(target().externalId, id, channel);
    }
    db.resetToBootstrap();
    stage("discord", "text");
    db.mutate((d) => { d.connections.find((c) => c.id === "c1")!.accessToken = "https://discord.com/api/v10/webhooks/1/abc"; });
    script = [[/webhooks\/1\/abc\?wait=true/, ok({ id: "d1", channel_id: "2" })]];
    assert.equal((await runTick()).published, 1);
    assert.match(hits.at(-1)!.body, /"parse":\[\]/, "a caption must not be able to ping everyone");
  });

  test("LinkedIn keeps text that contains brackets", async () => {
    assert.equal(linkedinText("4 BHK (corner) #villas"), "4 BHK \\(corner\\) #villas");
    stage("linkedin", "text");
    db.mutate((d) => { d.connections.find((c) => c.id === "c1")!.externalId = "urn:li:organization:1"; });
    script = [[/rest\/posts/, () => new Response("", { status: 201, headers: { "x-restli-id": "urn:li:share:1" } })]];
    assert.equal((await runTick()).published, 1);
  });

  test("X photo uses the current upload address", async () => {
    stage("x", "feed", ["image"]);
    script = [
      [/media\.example\.test/, () => new Response(new Uint8Array([1, 2]), { headers: { "content-type": "image/jpeg" } })],
      [/api\.x\.com\/2\/media\/upload$/, ok({ data: { id: "mm" } })],
      [/api\.x\.com\/2\/tweets$/, ok({ data: { id: "x1" } })],
    ];
    const r = await runTick();
    assert.equal(r.published, 1, JSON.stringify(r.details));
    assert.match(hits.at(-1)!.body, /"media_ids":\["mm"\]/);
  });

  test("TikTok receives the file itself", async () => {
    stage("tiktok", "reel", ["video"]);
    script = [
      [/media\.example\.test/, () => new Response(new Uint8Array(10), { headers: { "content-type": "video/mp4" } })],
      [/video\/init/, ok({ data: { publish_id: "pub", upload_url: "https://up.tiktok.test/1" } })],
      [/PUT https:\/\/up\.tiktok\.test/, () => new Response("", { status: 201 })],
      [/status\/fetch/, ok({ data: { status: "PUBLISH_COMPLETE", publicaly_available_post_id: ["99"] } })],
    ];
    const r = await runTick();
    assert.equal(r.published, 1, JSON.stringify(r.details));
    assert.equal(target().externalId, "99");
  });

  test("YouTube: a lost answer is looked up, not uploaded twice", async () => {
    stage("youtube", "short", ["video"]);
    let puts = 0;
    script = [
      [/media\.example\.test/, () => new Response(new Uint8Array(10), { headers: { "content-type": "video/mp4" } })],
      [/uploadType=resumable/, () => new Response("{}", { headers: { location: "https://yt.test/session" } })],
      [/PUT https:\/\/yt\.test\/session/, () => (puts++ === 0 ? Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNRESET" } }) : new Response(JSON.stringify({ id: "yt1" })))],
    ];
    const r = await runTick();
    assert.equal(r.published, 1, JSON.stringify(r.details));
    assert.equal(count(/uploadType=resumable/), 1);
  });
});

describe("a post never goes out twice", () => {
  const CREATE: Array<[Channel, Format, Array<"image">, typeof script, RegExp]> = [
    ["facebook", "text", [], [], /\/acct\/feed/],
    ["linkedin", "text", [], [], /rest\/posts/],
    ["x", "text", [], [], /2\/tweets/],
    ["telegram", "text", [], [], /sendMessage/],
    ["pinterest", "feed", ["image"], [], /\/pins$/],
    ["bluesky", "text", [], [[/createSession/, ok({ did: "did:x", handle: "d", accessJwt: "j" })]], /createRecord/],
    ["threads", "text", [], [[/POST .*\/acct\/threads$/, ok({ id: "b" })], [/GET .*\/b\?/, ok({ status: "FINISHED" })]], /threads_publish/],
  ];
  for (const [channel, format, media, before, create] of CREATE) {
    for (const [name, answer] of [["a server error", bad(502)], ["a dropped connection", dropped("ECONNRESET")]] as const) {
      test(`${channel}: ${name} while posting stops for a person`, async () => {
        stage(channel, format, media);
        if (channel === "linkedin") db.mutate((d) => { d.connections.find((c) => c.id === "c1")!.externalId = "urn:li:organization:1"; });
        script = [...before, [create, answer]];
        await runTick();
        assert.equal(target().status, "failed", target().error);
        await runTick(new Date(Date.now() + 3 * 3600_000));
        assert.equal(count(create), 1);
      });
    }
  }

  test("being told to slow down is tried again later, not at once", async () => {
    stage("telegram", "text");
    script = [[/sendMessage/, bad(429, { description: "Too Many Requests" })]];
    await runTick();
    assert.equal(target().status, "scheduled");
    await runTick();
    assert.equal(count(/sendMessage/), 1, "waits its turn");
    script = [[/sendMessage/, ok({ result: { message_id: 3, chat: { id: 1 } } })]];
    await runTick(new Date(Date.now() + 6 * 60_000));
    assert.equal(target().status, "published");
  });

  test("a run that died mid-send is flagged, not repeated", async () => {
    stage("telegram", "text", [], { sendingSince: new Date(Date.now() - 20 * 60_000).toISOString() });
    await runTick();
    assert.equal(hits.length, 0);
    assert.equal(target().status, "failed");
    assert.match(target().error ?? "", /may already be live/);
    script = [[/sendMessage/, ok({ result: { message_id: 3, chat: { id: 1 } } })]];
    db.mutate((d) => void posts.requeue(d.posts.find((p) => p.id === "p1")!));
    assert.equal((await runTick({ postId: "p1" })).published, 1, "a person can still send it");
  });

  test("two runs at once send one post", async () => {
    stage("telegram", "text");
    script = [[/sendMessage/, ok({ result: { message_id: 3, chat: { id: 1 } } })]];
    const [a, b] = await Promise.all([runTick(), runTick()]);
    assert.equal(a.published + b.published, 1);
    assert.equal(count(/sendMessage/), 1);
  });

  test("a post that is days late is held back", async () => {
    stage("telegram", "text");
    db.mutate((d) => { d.posts.find((p) => p.id === "p1")!.scheduledAt = new Date(Date.now() - 3 * 86_400_000).toISOString(); });
    await runTick();
    assert.equal(hits.length, 0);
    assert.match(target().error ?? "", /missed its time/);
  });
});

describe("sign-ins stay fresh", () => {
  const google = () => { process.env.GOOGLE_CLIENT_ID = "i"; process.env.GOOGLE_CLIENT_SECRET = "s"; };
  test("an expiring token is renewed, and an outage does not disconnect the account", async () => {
    google();
    stage("youtube", "short", ["video"]);
    const soon = (ms: number) => db.mutate((d) => { Object.assign(d.connections.find((c) => c.id === "c1")!, { refreshToken: "r", tokenExpiresAt: new Date(Date.now() + ms).toISOString() }); });
    soon(60_000);
    script = [[/oauth2\.googleapis\.com/, bad(503)]];
    assert.equal((await freshConnection("c1"))?.accessToken, "tok");
    script = [[/oauth2\.googleapis\.com/, ok({ access_token: "new", expires_in: 3600 })]];
    assert.equal((await freshConnection("c1"))?.accessToken, "new");
    soon(-1000);
    script = [[/oauth2\.googleapis\.com/, bad(400, { error: "invalid_grant" })]];
    assert.equal((await freshConnection("c1"))?.status, "expired");
  });
});

describe("writing a post", () => {
  const input = { caption: "New villas", connectionIds: ["c1"], format: "feed" as const, scheduledAt: new Date(Date.now() + 3600_000).toISOString() };
  test("rules of each network are checked before it is saved", () => {
    const brand = stage("instagram", "feed", ["image", "video"]);
    const build = (x: object) => posts.buildPost(db.read(), brand, { ...input, ...x }, "t");
    assert.equal(build({ mediaIds: ["m0"] }).ok, true);
    assert.equal(build({}).ok, false, "Instagram needs a photo or video");
    assert.equal(build({ mediaIds: ["m0"], caption: "x".repeat(3000) }).ok, false);
    assert.equal(build({ mediaIds: ["gone"] }).ok, false);
    assert.equal(build({ mediaIds: ["m0"], connectionIds: ["other"] }).ok, false);
    assert.equal(build({ mediaIds: ["m0"], status: "published" }).ok, false, "nobody can mark a post as published");
    assert.equal(build({ connectionIds: [], scheduledAt: undefined, status: "draft" }).ok, true, "a draft may be incomplete");
  });

  test("a post cannot use another brand's media or account", () => {
    stage("instagram", "feed", ["image"]);
    assert.equal(posts.buildPost(db.read(), "someone-else", { ...input, mediaIds: ["m0"] }, "t").ok, false);
  });

  test("changing a part-published post keeps what already went out", () => {
    const brand = stage("telegram", "text", [], { status: "published", externalId: "5" });
    const built = posts.buildPost(db.read(), brand, { ...input, caption: "Changed" }, "t", post());
    assert.ok(built.ok);
    assert.equal(built.ok && built.post.targets.length, 1);
    assert.equal(built.ok && built.post.targets[0].externalId, "5");
  });

  test("approval releases the post; sending it back does not", async () => {
    stage("telegram", "text");
    const set = (status: "needs_approval") => db.mutate((d) => { const p = d.posts.find((x) => x.id === "p1")!; p.status = status; p.targets[0].status = status; });
    set("needs_approval");
    await runTick();
    assert.equal(hits.length, 0, "waits for approval");
    db.mutate((d) => posts.approve(d.posts.find((x) => x.id === "p1")!, "lead", "approved"));
    script = [[/sendMessage/, ok({ result: { message_id: 3, chat: { id: 1 } } })]];
    assert.equal((await runTick()).published, 1);
  });

  test("the next open slot is on the brand's clock and skips taken ones", () => {
    const brand = db.read().brands[0].id;
    const from = new Date("2027-01-04T00:00:00Z"); // 05:30 in Hyderabad
    assert.equal(nextOpenSlot(db.read(), brand, from), "2027-01-04T05:30:00.000Z");
    stage("telegram", "text");
    db.mutate((d) => { d.posts.find((p) => p.id === "p1")!.scheduledAt = "2027-01-04T05:30:00.000Z"; });
    assert.equal(nextOpenSlot(db.read(), brand, from), "2027-01-04T12:30:00.000Z");
  });
});

describe("after it is out", () => {
  const conn = { id: "c1", channel: "facebook" as Channel, externalId: "acct", accessToken: "tok", handle: "x", status: "connected" } as import("../src/lib/types").Connection;
  test("only offers what the network allows", () => {
    assert.equal(actions.canDo("remove", "facebook", conn), true);
    assert.equal(actions.canDo("remove", "instagram", conn), false);
    assert.equal(actions.canDo("remove", "facebook", { ...conn, accessToken: undefined }), false);
  });
  test("takes down and answers comments", async () => {
    script = [[/DELETE .*\/acct_9/, ok({ success: true })], [/POST .*\/c9\/comments/, ok({ id: "r" })]];
    await actions.removePost("facebook", conn, "acct_9");
    await actions.replyToComment("facebook", conn, "c9", "Thank you");
    assert.equal(hits.length, 2);
  });
  test("every network in the list can validate a post", () => {
    for (const c of ["threads", "pinterest", "telegram", "bluesky", "discord", "tiktok", "youtube", "linkedin", "x"] as Channel[]) assert.ok(adapterFor(c), c);
  });
});

describe("permanent storage", () => {
  type Row = { collection: string; id: string; data: unknown; deleted: boolean; updated_at?: string };
  function memory() {
    const rows = new Map<string, Row>();
    let clock = Date.now();
    const state = { down: false };
    return {
      rows, state,
      backend: {
        async pull(since: string | null) {
          if (state.down) throw new Error("down");
          return structuredClone([...rows.values()].filter((r) => !since || r.updated_at! > since));
        },
        async push(list: Row[]) {
          if (state.down) throw new Error("down");
          for (const r of list) rows.set(`${r.collection}/${r.id}`, structuredClone({ ...r, updated_at: new Date((clock += 1)).toISOString() }));
        },
      },
    };
  }

  test("posts survive a new server, deletions stay deleted, tokens are scrambled", async () => {
    process.env.DATA_ENCRYPTION_KEY = "k";
    stage("telegram", "text");
    const m = memory();
    durable.useBackendForTests(m.backend);
    await durable.hydrate({ force: true });
    assert.equal(await durable.flush(), true);
    assert.doesNotMatch(JSON.stringify([...m.rows.values()]), /"accessToken":"tok"/);

    // A new server starts from the starter data and picks up what is stored.
    durable.useBackendForTests(null);
    db.resetToBootstrap();
    durable.useBackendForTests(m.backend);
    await durable.hydrate({ force: true });
    assert.equal(post().caption, "Hello");
    assert.equal(db.read().connections.find((c) => c.id === "c1")?.accessToken, "tok");

    db.mutate((d) => { d.posts = d.posts.filter((p) => p.id !== "p1"); });
    assert.equal(await durable.flush(), true);
    durable.useBackendForTests(null);
    durable.useBackendForTests(m.backend);
    await durable.hydrate({ force: true });
    assert.equal(db.read().posts.some((p) => p.id === "p1"), false);
    delete process.env.DATA_ENCRYPTION_KEY;
  });
});

describe("wording people see", () => {
  const { plainError } = require("../src/lib/plain-error") as typeof import("../src/lib/plain-error");
  const JARGON = /api|token|oauth|http|json|graph|upload-?post|\b\d{3}\b|_|#/i;

  test("technical refusals become plain sentences, and stay the same on a second pass", () => {
    for (const raw of [
      "Invalid API key", "Error validating access token: Session has expired", "(#200) Requires pages_manage_posts permission", "LinkedIn: HTTP 500",
      "Facebook could not be reached: fetch failed", "IG container error: ERROR", "X: 429 Too Many Requests", "Unsupported get request. (#100)",
      "TikTok returned no publish_id for the upload.", "Google Business: GBP_ACCOUNT_ID is not set.", "unknown error", "", undefined,
      "The publishing connector is not configured.", "LinkedIn accepted the post but returned no id for it.",
    ]) {
      const said = plainError(raw, "Facebook");
      assert.doesNotMatch(said, JARGON, `${raw} -> ${said}`);
      assert.equal(plainError(said, "Facebook"), said);
    }
  });
  test("an unclear outcome always says to look first", () => {
    for (const raw of ["LinkedIn accepted the post but returned no id for it.", "X: HTTP 502", "Threads could not be reached: The operation was aborted due to timeout"]) assert.match(plainError(raw, "X"), /before trying again/, raw);
  });
  test("useful sentences are kept word for word", () => {
    for (const s of [
      "Facebook does not mix videos into a photo set. Post the video on its own.", "Discord accepts up to 10 MB of files in one message.",
      "Threads needs to be connected again.", "The sign-in for this account has expired. Connect it again.", "Publishing is switched off on this copy of the dashboard.",
      "X has reached its limit of 25 posts in 24 hours. This one goes out when there is room.",
      "YouTube stopped answering during the upload, so the video may already be there. Check the channel before trying again.",
    ]) assert.equal(plainError(s, "X"), s);
  });
  test("a failed post stores the plain sentence", async () => {
    stage("telegram", "text");
    script = [[/./, bad(401, { description: "Unauthorized" })]];
    await runTick();
    assert.match(target().error ?? "", /needs to be connected again/);
    assert.doesNotMatch(JSON.stringify(db.read().activity.slice(0, 3)), /Unauthorized/);
  });
  test("the next open slot follows changed posting times", () => {
    const id = db.read().brands[0].id;
    db.mutate((d) => { d.brands[0].timezone = "Asia/Kolkata"; d.brands[0].postingTimes = ["09:15"]; });
    assert.equal(nextOpenSlot(db.read(), id, new Date("2030-01-01T00:00:00Z")), "2030-01-01T03:45:00.000Z");
  });
});
