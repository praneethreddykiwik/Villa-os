import { describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { dayKey, dayStart, nextWeekHour, weekHour, fromInput, toInput, clock, dayMonth, dayMonthYear, fullStamp, stamp, weekdayDay } from "../src/lib/when";

describe("dates read the same on every machine, in Hyderabad time", () => {
  test("late evening UTC is already the next day in Hyderabad", () => {
    const at = "2026-12-25T20:58:04Z";
    assert.equal(dayMonth(at), "26 Dec");
    assert.equal(dayMonthYear(at), "26 Dec 2026");
    assert.equal(stamp(at), "26 Dec, 2:28 am");
    assert.equal(fullStamp(at), "26 Dec 2026, 2:28 am");
    assert.equal(weekdayDay(at), "Saturday, 26 Dec");
    assert.equal(clock(at, true), "2:28:04 am");
  });
  test("noon and midnight", () => {
    assert.equal(clock("2026-06-01T06:30:00Z"), "12:00 pm");
    assert.equal(clock("2026-05-31T18:30:00Z"), "12:00 am");
  });
  test("a bad date is blank, never 'Invalid Date'", () => {
    assert.equal(stamp("nope"), "");
    assert.equal(fullStamp("nope"), "");
  });
  test("a typed time is a Hyderabad time, and comes back unchanged", () => {
    assert.equal(fromInput("2027-01-11T10:30")?.toISOString(), "2027-01-11T05:00:00.000Z");
    assert.equal(toInput("2027-01-11T05:00:00.000Z"), "2027-01-11T10:30");
    assert.equal(fromInput("2027-01-11")?.toISOString(), "2027-01-10T18:30:00.000Z");
    // A value that names its own zone is already exact.
    assert.equal(fromInput("2027-01-11T05:00:00.000Z")?.toISOString(), "2027-01-11T05:00:00.000Z");
    assert.equal(fromInput("soon"), null);
  });
  test("days start at midnight in Hyderabad, and weekly times land on the hour", () => {
    const at = "2026-12-25T20:58:04Z"; // Saturday 2:28 am
    assert.equal(dayKey(at), "2026-12-26");
    assert.equal(dayStart(at).toISOString(), "2026-12-25T18:30:00.000Z");
    assert.deepEqual(weekHour(at), { day: 6, hour: 2 });
    assert.equal(nextWeekHour(1, 18, 0, at).toISOString(), "2026-12-28T12:30:00.000Z");
    assert.equal(nextWeekHour(6, 9, 1, at).toISOString(), "2027-01-09T03:30:00.000Z");
  });
  test("server code never asks for the machine's own hour or day", () => {
    const bad: string[] = [];
    const walk = (dir: string) => {
      for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, f.name);
        if (f.isDirectory()) walk(p);
        else if (/\.tsx?$/.test(f.name)) {
          const src = fs.readFileSync(p, "utf8");
          if (src.startsWith('"use client"')) continue;
          for (const line of src.split("\n")) if (/^(?!\s*(\*|\/\/)).*\.(setHours|getHours|getDay|getDate|setDate|getMonth|toDateString)\(/.test(line)) bad.push(`${p}: ${line.trim()}`);
        }
      }
    };
    walk("src/lib");
    walk("src/app");
    assert.deepEqual(bad, []);
  });
  test("the lead screens save and show through it", () => {
    for (const f of ["src/lib/osf/crm.ts", "src/lib/osf/tasks.ts"]) {
      const src = fs.readFileSync(f, "utf8");
      assert.match(src, /fromInput\(value\)/, f);
      assert.doesNotMatch(src, /toLocaleString\("en-IN", \{\s*day/, f);
    }
  });
  test("no screen formats a date in whatever zone the server happens to use", () => {
    // These three show the viewer's own clock on purpose, and only in the browser.
    const own = /calendar-view|composer|post-details|charts-impl/;
    const bad: string[] = [];
    const walk = (dir: string) => {
      for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, f.name);
        if (f.isDirectory()) walk(p);
        else if (f.name.endsWith(".tsx") && !own.test(p)) {
          const src = fs.readFileSync(p, "utf8");
          for (const m of src.matchAll(/toLocale(?:Date|Time)String\([^;]*?\)|new Date\([^)]*\)\.toLocaleString\([^;]*?\)/g)) {
            if (!m[0].includes("timeZone")) bad.push(`${p}: ${m[0].slice(0, 60)}`);
          }
        }
      }
    };
    walk("src");
    assert.deepEqual(bad, []);
  });
});
