import { describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { mutate, read } from "../src/lib/db";
import { teamAnswers, upsertEntry } from "../src/lib/ops/knowledge";

describe("answers staff write reach the WhatsApp assistant", () => {
  const brandId = read().brands[0]?.id ?? "brand_test";
  const made: string[] = [];
  const add = (e: Partial<Parameters<typeof upsertEntry>[0]>) => {
    const row = upsertEntry({ brandId, question: "Q", answer: "A", source: "admin", ...e });
    made.push(row.id);
    return row.id;
  };

  test("written answers are included; a price only when marked public; seeded rows never", () => {
    const plain = add({ question: "Is there a clubhouse?", answer: "Yes, two.", topic: "amenities" });
    const hidden = add({ question: "Discount?", answer: "5%", topic: "pricing", public: false });
    const shown = add({ question: "Base rate?", answer: "7,700 a square foot", topic: "pricing", public: true });
    const seeded = add({ question: "Seeded", answer: "Seeded", source: "docs" });
    const ids = teamAnswers().map((e) => e.id);
    assert.ok(ids.includes(plain) && ids.includes(shown));
    assert.ok(!ids.includes(hidden), "a price nobody approved must stay out");
    assert.ok(!ids.includes(seeded));
    mutate((d) => { d.kbEntries = d.kbEntries.filter((e) => !made.includes(e.id)); });
  });

  test("the assistant's facts are built from them", () => {
    const kb = fs.readFileSync(path.resolve("src/lib/osf/agent/kb.ts"), "utf8");
    assert.equal(kb.match(/teamAnswers\(\)/g)?.length, 2, "both the full and the short fact sheet");
  });

  test("nothing in the app ships an invented project", () => {
    const hits: string[] = [];
    const walk = (dir: string) => {
      for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, f.name);
        if (f.isDirectory()) walk(p);
        else if (/\.tsx?$/.test(f.name) && /Glentree Meadows|PRM\/KA\/RERA/.test(fs.readFileSync(p, "utf8"))) hits.push(p);
      }
    };
    walk("src");
    assert.deepEqual(hits, []);
  });
});
