import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { isStaleVersionError, mayReload } from "../src/lib/stale-version";
import { mediaSrc, ownBrochure } from "../src/lib/osf/agent-media";

describe("a tab left open across a publish", () => {
  test("recognises missing files and missing server actions", () => {
    for (const [name, message] of [
      ["ChunkLoadError", "Loading chunk 42 failed.\n(error: https://x/_next/static/chunks/42.js)"],
      ["Error", "Loading CSS chunk 7 failed."],
      ["TypeError", "Importing a module script failed."],
      ["TypeError", "Failed to fetch dynamically imported module: https://x/a.js"],
      ["UnrecognizedActionError", 'Server Action "40ab" was not found on the server.'],
    ]) assert.equal(isStaleVersionError({ name, message }), true, message);
  });
  test("leaves real faults alone", () => {
    assert.equal(isStaleVersionError(new TypeError("undefined is not an object")), false);
    assert.equal(isStaleVersionError(new Error("Failed to fetch")), false);
    assert.equal(isStaleVersionError(null), false);
  });
  test("reloads once, never in a loop", () => {
    const m = new Map<string, string>();
    const store = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
    assert.equal(mayReload(store, 1_000_000), true);
    assert.equal(mayReload(store, 1_005_000), false);
    assert.equal(mayReload(store, 1_100_000), true);
    assert.equal(mayReload({ getItem: () => { throw new Error("blocked"); }, setItem: () => {} }, 1), false);
  });
});

describe("chat pictures written on a test machine", () => {
  test("open from this site", () => {
    assert.equal(mediaSrc("http://host.docker.internal:3000/brochures/Glentree%20Serenity%20(2).jpg"), "/brochures/Glentree%20Serenity%20(2).jpg");
  });
  test("only brochures have a copy here to fall back on", () => {
    assert.equal(ownBrochure("http://187.127.169.216:3000/brochures/a%20b.jpg"), "/brochures/a%20b.jpg");
    assert.equal(ownBrochure("http://187.127.169.216:3000/private/a.jpg"), null);
    assert.equal(ownBrochure("http://187.127.169.216:3000//evil.example/brochures/a.jpg"), null);
  });
  test("never turn into another website, and other addresses are untouched", () => {
    assert.equal(mediaSrc("http://localhost//evil.example/a.jpg"), "http://localhost//evil.example/a.jpg");
    assert.equal(mediaSrc("https://cdn.example/a.jpg"), "https://cdn.example/a.jpg");
    assert.equal(mediaSrc("lead/1.jpg"), "/api/osf/media/lead/1.jpg");
  });
});
