import { describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { isSameOrigin, safeNext } from "../src/lib/auth/request-guard";

const root = path.join(process.cwd(), "src/app/(app)");
const pages = (fs.readdirSync(root, { recursive: true }) as string[]).filter((f) => f.endsWith("page.tsx"));

describe("a refused page sends nothing", () => {
  for (const f of pages) {
    const src = fs.readFileSync(path.join(root, f), "utf8");
    if (/^["']use client/.test(src)) continue; // runs in the browser: it can only ask the guarded API
    if (/export \{ default, dynamic \} from "\.\/overview\/page"/.test(src)) continue; // checked as that page
    test(f, () => {
      const body = src.slice(src.search(/export default async function/));
      const gate = body.indexOf("const refused = await refusal();\n  if (refused) return refused;");
      assert.ok(gate > 0, "page does not check permission itself");
      assert.equal(body.indexOf("await"), gate + "const refused = ".length, "something is loaded before the check");
    });
  }
  test("no page puts records in its title, which is worked out before the check", () => {
    for (const f of pages) assert.doesNotMatch(fs.readFileSync(path.join(root, f), "utf8"), /generateMetadata/, f);
  });
});

describe("where a request came from and where it goes next", () => {
  const from = (h: Record<string, string>) => isSameOrigin({ headers: new Headers({ host: "app.test", ...h }) });
  test("another website is refused", () => {
    assert.equal(from({ origin: "https://evil.example" }), false);
    assert.equal(from({ origin: "https://sub.app.test" }), false);
    assert.equal(from({ origin: "null" }), false);
    assert.equal(from({ "sec-fetch-site": "cross-site" }), false);
    assert.equal(from({ "sec-fetch-site": "same-site" }), false);
  });
  test("the app itself, and scripts with their own credentials, are not", () => {
    assert.equal(from({ origin: "https://app.test", "sec-fetch-site": "same-origin" }), true);
    assert.equal(from({}), true);
  });
  test("a return path can never leave the site", () => {
    for (const bad of ["//evil.example", "/\\evil.example", "/\t/evil.example", "https://evil.example", "", null, "javascript:alert(1)"]) assert.equal(safeNext(bad), "/ops");
    assert.equal(safeNext("/voice?tab=calls"), "/voice?tab=calls");
  });
  test("every sign-in client keeps the session out of reach of scripts", () => {
    for (const f of ["src/middleware.ts", "src/app/auth/callback/route.ts", "src/app/(auth)/signin/actions.ts", "src/lib/auth/session.ts", "src/lib/supabase/client.ts", "src/lib/osf/supabase-auth.ts"]) {
      const src = fs.readFileSync(f, "utf8");
      const made = src.match(/createServerClient\((?!\))/g)?.length ?? 0;
      assert.equal(src.match(/cookieOptions: SESSION_COOKIE/g)?.length ?? 0, made, f);
      assert.doesNotMatch(src, /createBrowserClient/, f);
    }
  });
});
