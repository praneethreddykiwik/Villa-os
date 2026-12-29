import assert from "node:assert/strict";
import test, { after, before, describe } from "node:test";
import { cleanup, isolate } from "./helpers";

/** Sample accounts must look full on screen and must never reach a network. */
const dir = isolate("sample-data");
process.env.PLATFORM_DRIVER = "live";
process.env.UPLOAD_POST_API_KEY = "test-key";
after(() => cleanup(dir));

const db = require("../src/lib/db") as typeof import("../src/lib/db");
const s = require("../src/lib/sample") as typeof import("../src/lib/sample");
const { isUsableConnection, connectionProblem } = require("../src/lib/platforms/registry") as typeof import("../src/lib/platforms/registry");
const { hasDuePosts, runTick } = require("../src/lib/engine/publisher") as typeof import("../src/lib/engine/publisher");
const { retrieveAll } = require("../src/lib/engine/sync") as typeof import("../src/lib/engine/sync");
const { youtubeFreshnessInput } = require("../src/lib/engine/freshness") as typeof import("../src/lib/engine/freshness");
const { checkAll } = require("../src/lib/platforms/health") as typeof import("../src/lib/platforms/health");
const { dayKey } = require("../src/lib/when") as typeof import("../src/lib/when");
type Channel = import("../src/lib/types").ChannelId;

const realFetch = globalThis.fetch;
let asked: string[] = [];
let brandId = "";
const CHANNELS: Channel[] = ["instagram", "facebook", "linkedin", "youtube"];

before(() => {
  globalThis.fetch = (async (url: unknown) => { asked.push(String(url)); return new Response("{}", { status: 500 }); }) as typeof fetch;
  brandId = db.read().brands[0].id;
  db.mutate((d) => {
    for (const channel of CHANNELS) {
      const id = `demo_con_${channel}`;
      d.connections.push({ id, brandId, channel, handle: `@${channel}.sample`, externalId: `sample:${channel}`, status: "connected", scopes: [], avatarColor: "#000", followers: 100, connectedAt: new Date().toISOString() });
      for (let ago = -3; ago < 40; ago++) {
        d.dailyStats.push({ brandId, connectionId: id, channel, date: dayKey(Date.now() - ago * 86_400_000), followers: 100, followerDelta: 1, impressions: 200, reach: 100, engagements: 20, profileVisits: 5, linkClicks: 1, posts: 0, storyViews: 0, videoViews: 150 });
      }
    }
    const post = (id: string, status: "published" | "scheduled", at: number) => ({
      id, brandId, status, caption: id, hashtags: [], mediaIds: [], autoScheduled: false, approvals: [], createdBy: "t", createdAt: new Date(at).toISOString(), updatedAt: new Date(at).toISOString(), scheduledAt: new Date(at).toISOString(),
      publishedAt: status === "published" ? new Date(at).toISOString() : undefined,
      targets: CHANNELS.map((channel) => ({ connectionId: `demo_con_${channel}`, channel, format: "reel" as const, status, attempts: 0, externalId: status === "published" ? `sample:${id}:${channel}` : undefined })),
    });
    d.posts.push(post("shown", "published", Date.now() - 86_400_000), post("due", "scheduled", Date.now() - 60_000));
  });
});
after(() => { globalThis.fetch = realFetch; });

describe("sample accounts never act", () => {
  test("they are not usable, even with the publishing key set", () => {
    for (const c of db.read().connections) {
      assert.equal(isUsableConnection(c), false);
      assert.match(connectionProblem(c) ?? "", /sample/i);
    }
  });
  test("a due sample post is not sent, whether by the clock or by hand", async () => {
    assert.equal(hasDuePosts(), false);
    assert.equal((await runTick()).checked, 0);
    assert.equal((await runTick({ postId: "due" })).checked, 0);
    assert.equal(db.read().posts.find((p) => p.id === "due")?.status, "scheduled");
  });
  test("sync, freshness and health checks ask no network", async () => {
    const before = JSON.stringify(db.read().dailyStats);
    await retrieveAll(brandId, { silent: true });
    assert.equal(youtubeFreshnessInput(db.read(), brandId, CHANNELS).connected, false);
    assert.ok((await checkAll(db.read().connections)).every((h) => h.state === "unchecked"));
    assert.equal(JSON.stringify(db.read().dailyStats), before);
    assert.deepEqual(asked, []);
  });
});

describe("sample figures", () => {
  test("the analytics payload adds up over the chosen days and stops today", () => {
    const a = s.sampleAnalytics(db.read(), brandId, 7)!;
    assert.equal(a.sample, true);
    assert.equal(a.totalTimeseries.length, 7);
    assert.equal(a.totalTimeseries.at(-1)!.date, dayKey(Date.now()));
    assert.equal(a.summary.totalReach, 4 * 7 * 100);
    assert.equal(a.summary.totalViews, a.totalTimeseries.reduce((n, d) => n + d.views, 0));
  });
  test("YouTube videos and comments use ids the comments route accepts", () => {
    const snap = s.sampleYouTube(db.read(), s.sampleAccount(db.read(), brandId, "youtube")!);
    assert.equal(snap.videos.length, 1);
    assert.match(snap.videos[0].id, /^[\w-]{11}$/);
    assert.ok(s.isSampleVideo(snap.videos[0].id));
    assert.equal(s.isSampleVideo("dQw4w9WgXcQ"), false);
    assert.equal(s.sampleRecentComments(snap).length, 3);
    assert.equal(snap.videos[0].url, ""); // a made-up video must not link anywhere
  });
  test("connecting the real account removes the sample one and its days", () => {
    db.mutate((d) => s.dropSampleAccount(d, brandId, "instagram"));
    assert.equal(s.sampleAccount(db.read(), brandId, "instagram"), undefined);
    assert.ok(!db.read().dailyStats.some((r) => r.channel === "instagram"));
    assert.ok(db.read().dailyStats.some((r) => r.channel === "facebook"));
  });
  test("without sample accounts nothing changes", () => {
    db.mutate((d) => { d.connections = []; d.dailyStats = []; });
    assert.equal(s.sampleAnalytics(db.read(), brandId, 30), null);
    assert.equal(s.hasSampleData(db.read()), false);
  });
});
