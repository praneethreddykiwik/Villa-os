import { describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { readBody } from "../src/lib/api-body";

const req = (body: string) => new Request("http://x.test", { method: "POST", body });

function routes(dir = "src/app/api"): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((f) => {
    const p = path.join(dir, f.name);
    return f.isDirectory() ? routes(p) : f.name === "route.ts" ? [p] : [];
  });
}

describe("a damaged request gets a normal answer", () => {
  test("bad, empty and non-object bodies read as nothing", async () => {
    for (const b of ["{bad", "", "null", "7"]) assert.deepEqual(await readBody(req(b)), {});
    assert.deepEqual(await readBody<{ a: number }>(req('{"a":1}')), { a: 1 });
  });
});

describe("signed-in data is never kept in a shared cache", () => {
  test("no guarded route marks its answer public", () => {
    const bad = routes().filter((p) => {
      const src = fs.readFileSync(p, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
      return /guard\(|requirePermission\(|requireSession\(/.test(src) && /["'`]public,|s-maxage/.test(src);
    });
    assert.deepEqual(bad, []);
  });
});
