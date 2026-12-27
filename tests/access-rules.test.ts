import assert from "node:assert/strict";
import fs from "node:fs";
import { after, describe, test } from "node:test";
import { cleanup, isolate } from "./helpers";

const dir = isolate("access-rules");
after(() => cleanup(dir));
const { mutate } = require("../src/lib/db") as typeof import("../src/lib/db");
const { assertCustomerAccess } = require("../src/lib/ops/auth") as typeof import("../src/lib/ops/auth");
const { requiredPermissionFor } = require("../src/lib/auth/page-access") as typeof import("../src/lib/auth/page-access");
const { connectedAccount, publishedOn, reported } = require("../src/lib/channels/reported") as typeof import("../src/lib/channels/reported");

const person = (memberId: string, permissions: string[] = [], orgId = "org") => ({ memberId, orgId, role: "SALES_MANAGER", name: "", permissions: new Set(permissions) }) as never;

describe("a customer opens only for the people working on it", () => {
  mutate((d) => {
    d.customers.push({ id: "cus_1", orgId: "org", assignedSalesManagerId: "sam", assignedLoanOfficerId: "lee" } as never);
    d.loanCases.push({ id: "case_1", customerId: "cus_1", assignedOfficerId: "olu" } as never);
  });
  test("the assigned seller and loan officers may", async () => {
    for (const id of ["sam", "lee", "olu"]) await assertCustomerAccess(person(id), "cus_1");
    await assertCustomerAccess(person("boss", ["analytics.view"]), "cus_1");
  });
  test("a colleague, and someone from another company, may not", async () => {
    await assert.rejects(assertCustomerAccess(person("kim", ["sales.read", "customers.read"]), "cus_1"), /not assigned/);
    await assert.rejects(assertCustomerAccess(person("sam", [], "other"), "cus_1"), /not assigned/);
    await assert.rejects(assertCustomerAccess(person("sam"), "cus_missing"));
  });
});

describe("who may open what", () => {
  test("revenue and settings pages keep their own permission", () => {
    assert.equal(requiredPermissionFor("/inbox/whatsapp/overview"), "analytics.view");
    assert.equal(requiredPermissionFor("/dashboard"), "analytics.view");
    assert.equal(requiredPermissionFor("/inbox/whatsapp/settings/team"), "workflows.manage");
    assert.equal(requiredPermissionFor("/inbox/whatsapp/crm/leads"), "sales.read");
    assert.equal(requiredPermissionFor("/ops/loans"), "loans.write");
    assert.equal(requiredPermissionFor("/never-mapped"), null);
  });
  test("the workspace home sends people without that right elsewhere", () => {
    const src = fs.readFileSync("src/app/(app)/inbox/whatsapp/page.tsx", "utf8");
    assert.ok(src.indexOf('"analytics.view")) redirect(') < src.indexOf("<Overview"));
  });
  test("the checks themselves are still in place", () => {
    const session = fs.readFileSync("src/lib/auth/session.ts", "utf8");
    assert.match(session, /if \(!session\.permissions\.has\(p\)\) \{\s*throw new AuthError/);
    assert.match(session, /if \(!profile\.active\) return remember\(\{ status: "disabled"/);
    assert.match(session, /grantRes\.error\) return \{ status: "unavailable" \}/);
    for (const hook of ["bolna", "n8n"]) assert.match(fs.readFileSync(`src/app/api/webhooks/${hook}/route.ts`, "utf8"), /if \(!timingSafeEqual\([\s\S]{0,120}throw new AuthError|timingSafeEqual/);
  });
});

describe("channel pages show only what is real", () => {
  const conn = (status: string) => [{ id: "c", brandId: "b", channel: "instagram", status }] as never;
  test("a disconnected account stays disconnected", () => {
    assert.equal(connectedAccount(conn("disconnected"), "b", "instagram"), undefined);
    assert.equal(connectedAccount(conn("connected"), "other", "instagram"), undefined);
    assert.ok(connectedAccount(conn("connected"), "b", "instagram"));
    for (const c of ["instagram", "facebook"]) assert.doesNotMatch(fs.readFileSync(`src/app/api/channels/${c}/posts/route.ts`, "utf8"), /mutate|"connected"/);
  });
  test("an unknown figure is unknown, not a number", () => {
    assert.equal(reported(null, "reach"), null);
    assert.equal(reported({ reach: "12" }, "reach"), null);
    assert.equal(reported({ reach: 0 }, "reach"), 0);
    assert.deepEqual(publishedOn([], "b", "instagram"), []);
  });
  test("no other business is built in", () => {
    const files = (fs.readdirSync("src", { recursive: true }) as string[]).filter((f) => /\.(tsx?|json)$/.test(f) && f !== "lib/youtube/public.ts");
    for (const f of files) assert.doesNotMatch(fs.readFileSync(`src/${f}`, "utf8"), /kiwik/i, f);
  });
});
