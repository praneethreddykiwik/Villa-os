import { describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { isOptOut } from "../src/lib/contact/optout";

const src = (p: string) => fs.readFileSync(p, "utf8");

describe("stop means stop", () => {
  test("a request to stop is recognised without the assistant", () => {
    for (const t of ["STOP", "stop.", "Please stop", "Stop messaging", "unsubscribe", "opt out", "Please stop sending me the brochure", "don't call me", "do not contact me", "remove my number", "Dont message me again"])
      assert.equal(isOptOut(t), true, t);
  });
  test("a buyer's question is not", () => {
    for (const t of ["Is there a bus stop nearby?", "Can I stop by on Sunday?", "Please call me", "don't you have a 4 BHK?", "Where does the metro stop?", "Send me the brochure"])
      assert.equal(isOptOut(t), false, t);
  });
  test("it is recorded before the assistant runs, and both dialling paths ask", () => {
    const c = src("src/lib/osf/conversation.ts");
    assert.ok(c.indexOf("isOptOut(params.text)") < c.indexOf("runAgent({"));
    const q = src("src/lib/voice/queue.ts");
    assert.ok(q.indexOf("await hasOptedOut(entry.phone)") > 0 && q.indexOf("await hasOptedOut(entry.phone)") < q.indexOf("await startCall("));
    const d = src("src/app/api/voice/call/route.ts");
    assert.ok(d.indexOf("await hasOptedOut(phone)") > 0 && d.indexOf("await hasOptedOut(phone)") < d.indexOf("await startCall("));
  });
  test("the assistant remembers the end of a long chat, not the start", () => {
    for (const f of ["run", "run-groq"]) assert.match(src(`src/lib/osf/agent/${f}.ts`), /ascending: false \}\)\s*\.limit\(HISTORY_LIMIT\)/);
  });
  test("overlapping follow-up runs cannot both send", () => {
    assert.match(src("src/lib/ops/agent.ts"), /if \(ticking\) return busy;\s*ticking = true;/);
  });
});
