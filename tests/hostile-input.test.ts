import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { notText } from "../src/lib/api-body";
import { checkWebhookUrl } from "../src/lib/events/bus";
import { buildFilterGraph } from "../src/lib/media/render";
import { toCsv } from "../src/lib/osf/analytics";

describe("hostile input is refused or made harmless", () => {
  test("an object cannot be saved where text belongs", () => {
    assert.equal(notText({ title: "x", notes: { a: 1 } }, "title", "notes"), "notes");
    assert.equal(notText({ title: "x", notes: null }, "title", "notes", "other"), null);
  });
  test("a name cannot become a spreadsheet formula", () => {
    const cell = (v: string) => toCsv(["h"], [[v]]).split("\r\n")[1]!.replace(/^"/, "");
    for (const v of ["-2+3+cmd|' /C calc'!A0", "=1+1", "+1", "@SUM(A1)", "-A1"]) assert.ok(cell(v).startsWith("'"), v);
    for (const v of ["-25", "-1,200.50", "-3%", "Ananya Rao"]) assert.equal(cell(v).startsWith("'"), false, v);
  });
  test("private addresses are refused however they are written", () => {
    for (const h of ["[::127.0.0.1]", "[2002:7f00:1::]", "192.0.0.192", "198.18.0.1", "224.0.0.1", "[ff02::1]", "127.0.0.1", "[::1]"]) assert.ok(checkWebhookUrl(`https://${h}/x`), h);
    for (const h of ["example.com", "8.8.8.8", "[2606:4700::1111]"]) assert.equal(checkWebhookUrl(`https://${h}/x`), null, h);
  });
  test("a video caption stays a caption", () => {
    const edit = { speed: 1, brightness: 0, saturation: 1, focalX: 0.5, focalY: 0.5, captionsEnabled: false,
      overlays: [{ type: "text", text: "a',movie=/etc/passwd,drawtext=text='b", size: 40, x: 0.5, y: 0.5, color: "white:textfile=/etc/passwd", startSec: "0)':textfile=/x", endSec: 3 }] };
    const g = buildFilterGraph(edit as never, "9:16" as never, { width: 1080, height: 1920 });
    assert.doesNotMatch(g, /textfile/);
    assert.equal(g.split("drawtext=text='")[1]!.split("'")[0]!.includes("movie=/etc/passwd"), true, "the words stay inside the quotes");
  });
});

test("company website: a runaway or nameless address is refused before anything is saved", async () => {
  const { saveTenant } = await import("../src/lib/osf/settings");
  const base = { orgName: "Test Homes", currency: "INR", timezone: "Asia/Kolkata" };
  for (const website of ["https://example.com/" + "a".repeat(400), "https://glentreehomeshttps//example.com"]) {
    const r = await saveTenant({ ...base, website });
    assert.equal(r.ok, false);
    assert.match(r.ok ? "" : r.error, /Website/);
  }
});
