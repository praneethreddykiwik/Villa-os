import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { isOutage, withinDeadline } from "../src/lib/auth/outage";

test("an unreachable identity service is an outage", () => {
  assert.equal(isOutage({ name: "AuthRetryableFetchError", status: 0 }), true);
  assert.equal(isOutage({ name: "AuthApiError", status: 503 }), true);
});

test("a refusal is not: wrong passwords must keep the generic answer", () => {
  assert.equal(isOutage({ name: "AuthApiError", status: 400 }), false);
  assert.equal(isOutage({ name: "AuthApiError", status: 429 }), false);
  assert.equal(isOutage(null), false);
});

test("the front page keeps the session refresh, so a visit cannot sign anyone out", () => {
  const mw = fs.readFileSync("src/middleware.ts", "utf8");
  const list = mw.slice(mw.indexOf("const PUBLIC_PATHS"), mw.indexOf("];"));
  assert.ok(!/^\s*"\/",/m.test(list), "/ must not join PUBLIC_PATHS, which skips the refresh");
  assert.match(mw, /!signedIn && !landing/);
});

test("waiting on a dead identity service stops at the deadline", async () => {
  assert.equal(await withinDeadline(new Promise(() => {}), 20), "timeout");
  assert.equal(await withinDeadline(Promise.resolve("ok"), 1000), "ok");
  await assert.rejects(withinDeadline(Promise.reject(new Error("no")), 1000));
});
