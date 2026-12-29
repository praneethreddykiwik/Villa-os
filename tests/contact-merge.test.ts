import assert from "node:assert/strict";
import test from "node:test";
import { mergeContacts, type ContactLead } from "../src/lib/osf/contact-merge";

const lead = (over: Partial<ContactLead>): ContactLead => ({
  id: "l1", contact_id: null, phone: "910000000001", name: "Asha", email: null, pipeline_stage: "new",
  first_contact_at: "2026-12-01T00:00:00Z", last_contact_at: "2026-12-02T00:00:00Z", ...over,
});
const saved = {
  id: "c1", name: null, phone: "+91 0000000001", email: null, contact_type: "broker", company: "Acme", notes: null,
  first_seen_at: "2026-11-01T00:00:00Z", last_seen_at: "2026-11-02T00:00:00Z",
};

test("a lead with no saved contact still appears, linked to its lead", () => {
  const [row] = mergeContacts([], [lead({})]);
  assert.equal(row.name, "Asha");
  assert.equal(row.leadId, "l1");
  assert.equal(row.contact_type, "buyer");
});

test("a lead joins a saved contact by phone, however it is written", () => {
  const rows = mergeContacts([saved], [lead({})]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].name, "Asha");
  assert.equal(rows[0].contact_type, "broker");
  assert.equal(rows[0].last_seen_at, "2026-12-02T00:00:00Z");
});

test("two leads on one number are one person, and phoneless people stay apart", () => {
  assert.equal(mergeContacts([], [lead({}), lead({ id: "l2" })])[0].leadCount, 2);
  assert.equal(mergeContacts([], [lead({}), lead({ id: "l2" })])[0].leadId, null);
  assert.equal(mergeContacts([], [lead({ phone: null }), lead({ id: "l2", phone: null })]).length, 2);
});

test("someone who booked is a customer", () => {
  assert.equal(mergeContacts([], [lead({ pipeline_stage: "booked" })])[0].contact_type, "customer");
});
