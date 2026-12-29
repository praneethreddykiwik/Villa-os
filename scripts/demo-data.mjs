#!/usr/bin/env node
/**
 * SAMPLE DATA FOR DEMOS — written to the database in .env.
 *
 *   node --env-file=.env scripts/demo-data.mjs plan              # count, write nothing
 *   node --env-file=.env scripts/demo-data.mjs add               # add or refresh
 *   node --env-file=.env scripts/demo-data.mjs add --accounts    # also the sample social accounts and planned posts
 *   node --env-file=.env scripts/demo-data.mjs clear             # remove all of it
 *
 * Every record is invented and can be told apart from a real one:
 *   - customer tables: the id starts with 5a3b1e00-0000-4000-8000-
 *   - app records:     `seedTag: "DEMO_SAMPLE"`
 *   - people:          the name ends in "(Sample)"
 *   - phone numbers:   +91 00000 …, which no network can ring or message
 *
 * `clear` goes by those marks only, so real records are never touched.
 *
 * `--accounts` needs a site that knows about sample accounts
 * (src/lib/sample.ts); an older one would try to sync them.
 *
 * Villa units are left out on purpose: the WhatsApp assistant quotes
 * availability from that table to real customers.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const TAG = "DEMO_SAMPLE";
const ID_PREFIX = "5a3b1e00-0000-4000-8000-";
const ID_FROM = `${ID_PREFIX}000000000000`;
const ID_TO = `${ID_PREFIX}ffffffffffff`;
const DAY = 86_400_000;
const now = Date.now();

const [mode = "plan", ...flags] = process.argv.slice(2);
if (!["plan", "add", "clear"].includes(mode)) throw new Error("Use plan, add or clear.");
const withAccounts = flags.includes("--accounts");

const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL;
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!URL_ || !KEY) throw new Error("Run with --env-file=.env (Supabase address and service key needed).");

async function api(path, init = {}) {
  const res = await fetch(`${URL_}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, "Content-Type": "application/json", ...init.headers },
    signal: AbortSignal.timeout(30_000),
  });
  const body = await res.text();
  if (!res.ok) throw new Error(`${init.method ?? "GET"} ${path.split("?")[0]}: ${res.status} ${body.slice(0, 300)}`);
  return body ? JSON.parse(body) : null;
}

/* ------------------------------------------------------------- small helpers */

// Seeded, so running it again gives the same people and the same shapes.
let state = 20261229;
const rnd = () => ((state = (state * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const between = (a, b) => a + rnd() * (b - a);
const int = (a, b) => Math.floor(between(a, b + 1));
const pick = (list) => list[int(0, list.length - 1)];
const iso = (ms) => new Date(ms).toISOString();
const day = (ms) => new Date(ms + 5.5 * 3_600_000).toISOString().slice(0, 10); // Hyderabad day
/** A moment `ago` days back at an Indian clock time. */
const at = (ago, hour = int(9, 19), minute = int(0, 59)) =>
  Math.min(Date.parse(`${day(now - ago * DAY)}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00+05:30`), ago >= 0 ? now - 60_000 : Infinity);
/** One id space for all customer tables: table number, then row number. */
const uuid = (table, n) => `${ID_PREFIX}${table.toString(16).padStart(4, "0")}${n.toString(16).padStart(8, "0")}`;
const sample = (name) => `${name} (Sample)`;

/* --------------------------------------------------------- customer database */

const TEAM = 1, LEAD = 2, CONV = 3, MSG = 4, VISIT = 5, BOOK = 6, PAY = 7, FOLLOW = 8, TASK = 9, CAMP = 10, ACT = 11, OBJ = 12, QUES = 13, TOUCH = 14, HAND = 15, CAST = 16;

const PEOPLE = [
  "Aarav Kapoor", "Meera Nambiar", "Rohan Deshpande", "Ishita Banerjee", "Karthik Subramaniam", "Nandini Rao", "Vivaan Joshi", "Tanvi Kulkarni",
  "Harish Goud", "Pooja Agarwal", "Siddharth Menon", "Lavanya Reddy", "Yusuf Khan", "Divya Chandra", "Abhinav Sinha", "Shreya Patil",
  "Naveen Yadav", "Ritika Saxena", "Manoj Pillai", "Aditi Bhatt", "Suresh Naidu", "Farah Siddiqui", "Gaurav Malik", "Keerthi Varma",
  "Pranav Iyer", "Swati Mishra", "Dinesh Chowdary", "Anjali Thomas", "Rahul Bhandari", "Sneha Gowda", "Vikram Rathore", "Bhavana Shetty",
  "Arvind Krishnan", "Neelam Jain", "Tarun Mehra", "Padma Lakshmanan", "Omkar Sawant", "Zoya Ahmed", "Rajeev Nair", "Mounika Prasad",
  "Chetan Arora", "Kavitha Murthy", "Nikhil Bose", "Simran Gill", "Venkat Raman", "Ira Dutta", "Sameer Qazi", "Hema Latha",
];
const STAGES = [
  ["new", 7], ["contacted", 7], ["qualifying", 6], ["qualified", 6], ["site_visit_scheduled", 5],
  ["site_visit_completed", 5], ["negotiation", 4], ["token_paid", 2], ["booked", 4], ["lost", 2],
];
const SCORE = { new: [12, 35], contacted: [25, 48], qualifying: [42, 60], qualified: [58, 74], site_visit_scheduled: [66, 82], site_visit_completed: [70, 88], negotiation: [80, 94], token_paid: [88, 97], booked: [92, 99], lost: [10, 30] };
const CAMPAIGNS = [
  ["Serenity Launch: East Facing Villas", "meta", 600000, 412000, 1840000, 27400],
  ["Weekend Site Visit Drive", "meta", 350000, 288000, 1120000, 19800],
  ["Villas in West Hyderabad (Search)", "google", 450000, 331000, 402000, 14600],
  ["NRI Buyers: Gulf and US", "google", 300000, 176000, 268000, 6900],
];
const SOURCES = ["whatsapp", "whatsapp", "instagram", "facebook", "website", "referral", "walk_in"];

function customerRows(types) {
  const project = types[0]?.project_id ?? null;
  const t = Object.fromEntries(["villa_team_members", "villa_campaigns", "villa_leads", "villa_conversations", "villa_messages", "villa_site_visits", "villa_bookings", "villa_payments", "villa_follow_ups", "villa_tasks", "villa_activities", "villa_objections", "villa_questions", "villa_touchpoints", "villa_handoffs", "villa_broadcasts"].map((k) => [k, []]));

  // Not active and not taking leads, so no real customer can be handed to one.
  [["Ananya Rao", 60000000], ["Kiran Teja", 50000000], ["Rahul Varma", 50000000], ["Sara Fernandes", 40000000]].forEach(([name, quota], i) =>
    t.villa_team_members.push({ id: uuid(TEAM, i), name: sample(name), email: `sample.rep${i + 1}@example.invalid`, role: "property_consultant", department: "Sales", quota_inr: quota, is_active: false, accepts_leads: false }));
  const rep = (i) => uuid(TEAM, i % 4);

  CAMPAIGNS.forEach(([name, platform, budget, spent, impressions, clicks], i) =>
    t.villa_campaigns.push({ id: uuid(CAMP, i), name: sample(name), platform, status: i === 3 ? "paused" : "active", project_id: project, start_date: day(now - 58 * DAY), budget_inr: budget, spent_inr: spent, impressions, clicks }));

  // Spread the stages through the dates; a booked lead has had time to book.
  const stages = STAGES.flatMap(([s, n]) => Array(n).fill(s));
  let msg = 0, visit = 0, book = 0, pay = 0, follow = 0, task = 0, act = 0, obj = 0, ques = 0, touch = 0, hand = 0;
  stages.forEach((stage, i) => {
    const id = uuid(LEAD, i), conv = uuid(CONV, i), name = sample(PEOPLE[i]), first = PEOPLE[i].split(" ")[0];
    const phone = `91000000${1000 + i}`; // stored without the plus, as the assistant does
    const depth = STAGES.findIndex(([s]) => s === stage);
    const ago = stage === "new" ? between(0, 6) : stage === "lost" ? between(25, 50) : Math.min(57, between(1 + depth * 2, 12 + depth * 5));
    const created = at(ago);
    const type = pick(types);
    // Two leads in five come from an ad, shared out over the four campaigns.
    const ad = i % 5 < 2 ? (i % 5) * 2 + (Math.floor(i / 5) % 2) : -1;
    const source = ad >= 0 ? (ad < 2 ? "meta_ads" : "google_ads") : pick(SOURCES);
    const campaign = ad >= 0 ? t.villa_campaigns[ad].name : null;
    const score = int(...SCORE[stage]);
    const temperature = stage === "lost" ? "cold" : score >= 72 ? "hot" : score >= 42 ? "warm" : "cold";
    const last = Math.min(now - 30 * 60_000, created + between(0.02, Math.max(0.05, ago * 0.9)) * DAY);
    const budget = Math.round(type.price_inr / 1e6) * 1e6;
    const owner = stage === "new" || (stage === "negotiation" && i % 2) ? null : rep(i);
    const visited = depth >= 5 && depth <= 8;
    t.villa_leads.push({
      id, phone, name, email: `sample.${first.toLowerCase()}@example.invalid`, city: pick(["Hyderabad", "Hyderabad", "Hyderabad", "Bengaluru", "Chennai", "Pune", "Dubai"]), country: "India",
      preferred_language: pick(["en", "en", "te", "hi"]), project_interest: project, villa_type_interest: type.id, bedrooms: type.bedrooms,
      budget_min_inr: Math.max(0, budget - 4_000_000), budget_max_inr: budget + 3_000_000, buyer_purpose: pick(["self_use", "family", "investment", "nri_purchase"]),
      purchase_timeline: depth >= 6 ? "within_1_month" : pick(["1_3_months", "3_6_months", "researching"]), financing_preference: pick(["cash", "home_loan", "combination"]),
      facing_preference: pick(["East", "West"]), requirements_notes: `Interested in ${type.name}.`, lead_score: score, lead_temperature: temperature, pipeline_stage: stage,
      sentiment: stage === "lost" ? "negative" : depth > 4 ? "positive" : "neutral",
      ai_summary: `${first} is looking at a ${type.name} villa at Glentree Serenity. Sample record.`,
      assigned_to: owner, source, campaign, utm: { sample: TAG }, brochure_sent: depth > 0, floor_plan_sent: depth > 2, price_sheet_sent: depth > 3,
      handoff_status: depth >= 6 && stage !== "lost" ? "accepted" : "none", conversion_confirmed: stage === "booked" ? true : null, notes: "Sample record for demos.",
      first_contact_at: iso(created), last_contact_at: iso(last), created_at: iso(created), updated_at: iso(last),
    });

    const talk = [
      ["customer", `Hi, I saw Glentree Serenity ${source === "referral" ? "through a friend" : "online"}. Do you have 4 bedroom villas?`],
      ["agent", `Hello ${first}! Yes, Glentree Serenity has villas on 200, 267 and 300 sq. yard plots. Are you looking to live there or invest?`],
      ["customer", pick(["To live there with my family.", "Mostly as an investment.", "We want to move next year."])],
      ["agent", "Thank you. Would you like the brochure and floor plan for the east facing villas?"],
      ["customer", pick(["Yes please, and the price.", "Yes. Is a home loan possible?", "Please send. We can visit on Saturday."])],
      ["agent", "Sent. Our team can also show you around the site this week. Which day suits you?"],
      ["customer", pick(["Saturday morning is good.", "Let me check with my family.", "Sunday after 11."])],
      ["human_agent", "Noted. I will call you to confirm the time."],
    ].slice(0, stage === "new" ? 2 : depth < 3 ? 6 : 8);
    t.villa_conversations.push({ id: conv, lead_id: id, channel: "whatsapp", status: ["booked", "lost"].includes(stage) ? "closed" : "open", started_at: iso(created), last_message_at: iso(last), message_count: talk.length, summary: "Sample conversation." });
    talk.forEach(([role, body], n) => t.villa_messages.push({ id: uuid(MSG, msg++), conversation_id: conv, lead_id: id, role, channel: "whatsapp", body, created_at: iso(created + ((last - created) * n) / (talk.length - 1)) }));

    t.villa_touchpoints.push({ id: uuid(TOUCH, touch++), lead_id: id, channel: source, campaign, detail: "First contact", occurred_at: iso(created) });
    if (depth > 1) t.villa_touchpoints.push({ id: uuid(TOUCH, touch++), lead_id: id, channel: "whatsapp", campaign, detail: "Asked for the brochure", occurred_at: iso((created + last) / 2) });
    t.villa_activities.push({ id: uuid(ACT, act++), lead_id: id, actor: "Assistant", activity_type: "lead_created", description: `New enquiry from ${name}`, channel: "whatsapp", metadata: { sample: TAG }, created_at: iso(created) });
    if (depth > 0) t.villa_activities.push({ id: uuid(ACT, act++), lead_id: id, actor: "Assistant", activity_type: "brochure_sent", description: `Brochure sent to ${name}`, channel: "whatsapp", metadata: { sample: TAG }, created_at: iso((created + last) / 2) });

    if (stage === "site_visit_scheduled" || visited) {
      const done = visited ? Math.max(created + 3_600_000, last - between(0.5, 3) * DAY) : null;
      const when = visited ? done : at(-(1 + (visit % 5)), 10 + (visit % 6), 0);
      t.villa_site_visits.push({ id: uuid(VISIT, visit++), lead_id: id, project_id: project, assigned_to: owner, scheduled_at: iso(when), completed_at: visited ? iso(done) : null, visitor_count: int(1, 4), visit_type: "site", status: visited ? "completed" : visit % 2 ? "confirmed" : "scheduled", outcome: visited ? "Interested" : null, feedback: visited ? pick(["Liked the clubhouse and the wide roads.", "Prefers an east facing plot.", "Wants to bring parents for a second visit."]) : null, notes: "Sample record for demos.", created_at: iso(visited ? Math.max(created, done - 2 * DAY) : last) });
    }
    if (stage === "token_paid" || stage === "booked") {
      const booked = Math.min(now - 3_600_000, last + between(0, 2) * DAY), value = type.price_inr;
      const token = 1_000_000, paid = stage === "booked" ? Math.round(value * 0.2) : token, bid = uuid(BOOK, book);
      t.villa_bookings.push({ id: bid, booking_number: `SAMPLE-${String(++book).padStart(3, "0")}`, lead_id: id, project_id: project, villa_type_id: type.id, customer_name: name, customer_phone: phone, kyc_complete: stage === "booked", value_inr: value, token_amount_inr: token, amount_paid_inr: paid, booking_date: day(booked), agreement_date: stage === "booked" ? day(booked) : null, status: stage === "booked" ? "signed" : "token_paid", payment_status: "partial", assigned_to: owner, source, campaign, notes: "Sample record for demos.", created_at: iso(booked) });
      [["Token amount", token, 0, true], ["On agreement", Math.round(value * 0.2) - token, 7, stage === "booked"], ["Foundation complete", Math.round(value * 0.25), 60, false], ["Structure complete", Math.round(value * 0.25), 150, false]].forEach(([milestone, amount, due, settled]) =>
        t.villa_payments.push({ id: uuid(PAY, pay++), booking_id: bid, milestone, amount_inr: amount, due_date: day(booked + due * DAY), paid_date: settled ? day(booked) : null, status: settled ? "paid" : "pending", created_at: iso(booked) }));
    }
    if (depth >= 1 && depth <= 6 && i % 2 === 0) {
      // Already marked as seen by the dispatcher, so it will not try to send it.
      const due = follow % 4 === 0 ? Date.parse(`${day(now)}T23:00:00+05:30`) : at(-(1 + (follow % 6)), 11, 0);
      t.villa_follow_ups.push({ id: uuid(FOLLOW, follow++), lead_id: id, assigned_to: owner, scheduled_at: iso(due), status: "pending", channel: "call", message: "Call back about the price and the site visit.", notes: "Sample record for demos.", dispatched_at: iso(now) });
    }
    if (depth >= 3 && depth <= 7) {
      t.villa_tasks.push({ id: uuid(TASK, task++), title: pick(["Send the price sheet", "Call to confirm the visit", "Share home loan options", "Prepare the agreement"]), description: `For ${name}`, lead_id: id, assigned_to: owner, status: pick(["pending", "pending", "in_progress", "completed"]), priority: pick(["medium", "high", "urgent"]), task_type: "follow_up", due_at: iso(at(-int(0, 5), 17, 0)), created_at: iso(last) });
    }
    if (depth >= 6 && stage !== "lost") t.villa_handoffs.push({ id: uuid(HAND, hand++), lead_id: id, conversation_id: conv, assigned_to: owner, reason: "Ready to discuss price", payload: "Sample record for demos.", notified: true, notified_at: iso(last), created_at: iso(last) });
    if (i % 2) t.villa_objections.push({ id: uuid(OBJ, obj++), lead_id: id, conversation_id: conv, category: pick(["price", "price", "location", "timeline", "financing"]), verbatim: "Sample objection.", created_at: iso(last) });
    t.villa_questions.push({ id: uuid(QUES, ques++), lead_id: id, conversation_id: conv, topic: pick(["pricing", "pricing", "home_loan", "location", "amenities", "possession"]), verbatim: pick(["What is the final price with charges?", "Which banks give a loan?", "When can we move in?", "Is there a clubhouse?"]), created_at: iso(last) });
  });

  // Finished campaigns only: "scheduled" or "sending" is what the sender picks up.
  [["Weekend open house invitation", 420, 21], ["East facing villas: price update", 310, 9]].forEach(([name, total, ago], i) =>
    t.villa_broadcasts.push({ id: uuid(CAST, i), name: sample(name), channel: "whatsapp", status: "completed", audience: {}, variables: [], started_at: iso(at(ago, 11)), completed_at: iso(at(ago, 12)), total, sent: total - 6, delivered: Math.round(total * 0.94), read: Math.round(total * 0.71), failed: 6, created_at: iso(at(ago, 10)) }));
  return t;
}

/* --------------------------------------------------------------- app records */

const ACCOUNTS = [
  // channel, handle, followers today, daily growth, daily reach, posts per week
  ["instagram", "@glentree.sample", 18400, 42, 9200, 5],
  ["facebook", "Glentree Villas (Sample)", 9600, 14, 4100, 3],
  ["linkedin", "Glentree Villas (Sample)", 3250, 9, 1300, 2],
  ["youtube", "@glentree-sample", 6100, 18, 5200, 2],
  ["google_business", "Glentree Villas (Sample)", 0, 0, 900, 1],
];
const con = (channel) => `demo_con_${channel}`;
const CAPTIONS = [
  ["Morning light in the living room at Serenity", "reel"], ["Walk through a 300 sq. yard villa", "reel"], ["Why east facing plots go first", "carousel"], ["Clubhouse progress this month", "feed"],
  ["Three questions to ask before buying a villa", "carousel"], ["Sunset from the terrace", "reel"], ["Meet the site team", "feed"], ["Home loan papers in one list", "carousel"],
  ["The kitchen, from plan to finish", "reel"], ["Weekend site visits are open", "feed"], ["Tree-lined roads at Serenity", "reel"], ["200 or 267 sq. yards: how to choose", "carousel"],
  ["Five minutes from the main road", "reel"], ["A home office with a garden view", "feed"], ["Construction update from the drone", "reel"], ["What families like most here", "carousel"],
  ["Pool deck, first look", "reel"], ["How the payment plan works", "carousel"], ["Rainwater harvesting explained", "feed"], ["A quiet evening at Serenity", "reel"],
];

function appRecords(brandId, opsRows) {
  const out = [];
  const add = (collection, id, data) => out.push({ collection, id, data: { ...data, seedTag: TAG }, deleted: false });

  // 180 days back so "compared with the period before" works, and 30 ahead so
  // the charts stay full until the next refresh. Every screen stops at today.
  const weekly = [0.86, 0.92, 0.95, 1, 1.06, 1.22, 1.18];
  for (const [channel, , followers, growth, reach, perWeek] of ACCOUNTS) {
    let level = followers - growth * 180;
    for (let d = -180; d <= 30; d++) {
      const date = day(now + d * DAY);
      const trend = 0.62 + 0.38 * ((d + 180) / 180);
      const r = Math.round(reach * trend * weekly[new Date(`${date}T00:00:00Z`).getUTCDay()] * between(0.82, 1.2) * (rnd() < 0.04 ? 1.9 : 1));
      const delta = growth ? Math.round(growth * between(0.4, 1.6)) : 0;
      level += delta;
      const impressions = Math.round(r * between(1.3, 1.6));
      add("dailyStats", `${con(channel)}|${date}`, {
        brandId, connectionId: con(channel), channel, date, followers: Math.round(level), followerDelta: delta, impressions, reach: r,
        engagements: Math.round(impressions * between(0.035, 0.06)), profileVisits: Math.round(r * 0.04), linkClicks: Math.round(r * between(0.008, 0.016)),
        posts: rnd() < perWeek / 7 ? 1 : 0, storyViews: channel === "instagram" ? Math.round(r * 0.3) : 0, videoViews: Math.round(impressions * (channel === "youtube" ? 1 : 0.55)),
      });
    }
  }

  CAPTIONS.forEach(([caption, format], i) => {
    const when = at(1 + i * 2.6, [9, 12, 18, 19][i % 4], 0);
    const channels = [["instagram", format], ["facebook", format === "carousel" ? "carousel" : format], ...(i % 3 === 0 ? [["linkedin", "feed"]] : []), ...(format === "reel" ? [["youtube", "short"]] : [])];
    const impressions = Math.round(between(6000, 21000) * (format === "reel" ? 1.8 : 1)), reach = Math.round(impressions * 0.74);
    const likes = Math.round(impressions * between(0.03, 0.055)), comments = Math.round(likes * 0.06), shares = Math.round(likes * 0.09), saves = Math.round(likes * 0.14);
    add("posts", `demo_post_${i}`, {
      id: `demo_post_${i}`, brandId, status: "published", caption, hashtags: ["GlentreeSerenity", "Hyderabad"], mediaIds: [], autoScheduled: i % 3 === 0, approvals: [], createdBy: "Sample data",
      createdAt: iso(when - 2 * DAY), updatedAt: iso(when), scheduledAt: iso(when), publishedAt: iso(when),
      targets: channels.map(([channel, f]) => ({ connectionId: con(channel), channel, format: f, status: "published", externalId: `sample:${i}:${channel}`, attempts: 1 })),
      metrics: { impressions, reach, likes, comments, shares, saves, videoViews: format === "reel" ? Math.round(impressions * 0.9) : 0, completionRate: format === "reel" ? between(0.28, 0.5) : 0, retention3s: format === "reel" ? between(0.5, 0.75) : 0, profileVisits: Math.round(reach * 0.03), linkClicks: Math.round(reach * 0.012), followsFromPost: int(3, 40), engagementRate: ((likes + comments + shares + saves) / impressions) * 100, updatedAt: iso(now) },
    });
  });
  ["Diwali lights at the entrance", "Floor plan: 267 sq. yards, west facing", "Resident story: moving from an apartment"].forEach((caption, i) =>
    add("posts", `demo_draft_${i}`, { id: `demo_draft_${i}`, brandId, status: i === 1 ? "needs_approval" : "draft", caption, hashtags: ["GlentreeSerenity"], mediaIds: [], autoScheduled: false, approvals: [], createdBy: "Sample data", createdAt: iso(at(i + 1)), updatedAt: iso(at(i + 1)), targets: [] }));

  if (withAccounts) {
    for (const [channel, handle, followers] of ACCOUNTS) {
      add("connections", con(channel), { id: con(channel), brandId, channel, handle, externalId: `sample:${channel}`, status: "connected", scopes: [], avatarColor: "#2b59ff", followers, connectedAt: iso(now - 180 * DAY), lastSyncedAt: iso(now) });
    }
    for (const [channel, handle] of [["meta_ads", "Meta Ads (Sample)"], ["google_ads", "Google Ads (Sample)"]]) {
      add("connections", con(channel), { id: con(channel), brandId, channel, handle, externalId: `sample:${channel}`, status: "connected", scopes: [], avatarColor: "#2b59ff", followers: 0, connectedAt: iso(now - 180 * DAY), lastSyncedAt: iso(now) });
    }
    ["New walkthrough: 300 sq. yards", "Weekend visit slots", "Clubhouse in one minute", "Ask us anything: home loans", "Garden villas, first look"].forEach((caption, i) => {
      const when = iso(at(-(1 + i * 2), [18, 9, 19, 12, 18][i], 0));
      add("posts", `demo_next_${i}`, { id: `demo_next_${i}`, brandId, status: "scheduled", caption, hashtags: ["GlentreeSerenity"], mediaIds: [], autoScheduled: true, approvals: [], createdBy: "Sample data", createdAt: iso(now), updatedAt: iso(now), scheduledAt: when, targets: ["instagram", "facebook"].map((channel) => ({ connectionId: con(channel), channel, format: i % 2 ? "feed" : "reel", status: "scheduled", attempts: 0 })) });
    });
  }

  const ADS = [["meta_ads", "Serenity Launch (Sample)", "Leads", 9000, 3.4], ["meta_ads", "Site Visit Drive (Sample)", "Conversions", 6500, 2.6], ["google_ads", "Villas in Hyderabad: Search (Sample)", "Leads", 7500, 3.9], ["google_ads", "NRI Buyers (Sample)", "Leads", 3500, 1.4]];
  ADS.forEach(([platform, name, objective, daily, roas], i) => {
    const c = `demo_cmp_${i}`, s = `demo_set_${i}`, a = `demo_ad_${i}`;
    let lifetime = 0;
    for (let d = -180; d <= 30; d++) {
      const date = day(now + d * DAY), spend = Math.round(daily * between(0.8, 1.1)), impressions = Math.round((spend / (platform === "meta_ads" ? 190 : 420)) * 1000), clicks = Math.round(impressions * (platform === "meta_ads" ? 0.016 : 0.041) * between(0.85, 1.15)), frequency = platform === "meta_ads" ? between(1.6, 2.7) : 1.2;
      if (d <= 0) lifetime += spend;
      // The id keeps the row's identity stable; without one it is a hash of the text.
      const id = `demo_ads_${i}_${date}`;
      add("adStats", id, { id, brandId, platform, campaignId: c, adSetId: s, adId: a, date, impressions, clicks, spend, conversions: Math.max(0, Math.round(clicks * 0.035 * between(0.6, 1.4))), conversionValue: Math.round(spend * roas * between(0.7, 1.3)), frequency, reach: Math.round(impressions / frequency), videoPlays: platform === "meta_ads" ? Math.round(impressions * 0.4) : 0, thruPlays: platform === "meta_ads" ? Math.round(impressions * 0.12) : 0 });
    }
    add("adCampaigns", c, { id: c, brandId, connectionId: con(platform), platform, name, objective, status: i === 3 ? "paused" : "active", dailyBudget: daily, lifetimeSpend: lifetime, startDate: day(now - 180 * DAY), adSets: [{ id: s, campaignId: c, name: "Hyderabad, 30 to 55", audience: "Home buyers near Hyderabad", placements: platform === "meta_ads" ? ["Feed", "Reels", "Stories"] : ["Search"], ads: [{ id: a, adSetId: s, name: "Villa walkthrough", creativeThumb: "", format: "reel", status: i === 3 ? "paused" : "active" }] }] });
  });

  const REVIEWS = [[5, "The site team was patient and showed us three plots. Very clear about the charges."], [5, "Loved the wide roads and the open space."], [4, "Good villas. The wait for the price sheet was a day longer than promised."], [5, "Our second visit was even better. The clubhouse is coming up well."], [3, "Nice project, but parking near the sales office is tight."], [5, "Helpful with the home loan papers."], [4, "Quality of the sample villa is very good."], [2, "Had to call twice before anyone answered."], [5, "Quiet location and good neighbours."], [4, "Clear answers on WhatsApp, even late in the evening."], [5, "Everything matched the brochure."], [4, "Would like more shade in the visitor area."]];
  REVIEWS.forEach(([rating, text], i) => {
    const id = `demo_rev_${i}`, replied = i % 3 !== 2, when = at(2 + i * 6);
    add("reviews", id, { id, brandId, source: i % 4 === 3 ? "facebook" : "google", author: sample(PEOPLE[(i * 3) % PEOPLE.length]), rating, text, createdAt: iso(when), replied, ...(replied ? { reply: "Thank you for visiting us. We are glad to help any time.", repliedAt: iso(when + DAY / 2) } : {}), sentiment: rating >= 4 ? "positive" : rating === 3 ? "neutral" : "negative", topics: [["staff", "pricing"], ["location"], ["amenities"], ["response time"]][i % 4] });
  });

  ["villas in hyderabad", "luxury villas near me", "gated community villas"].forEach((keyword, n) => {
    for (let row = 0; row < 7; row++) for (let col = 0; col < 7; col++) {
      const id = `demo_rank_${n}_${row}_${col}`, far = Math.hypot(row - 3, col - 3);
      add("rankGrid", id, { id, brandId, keyword, row, col, lat: 17.45 + (3 - row) * 0.012, lng: 78.35 + (col - 3) * 0.012, rank: Math.min(20, Math.max(1, Math.round(1 + far * (0.7 + n * 0.5) + between(0, 1.2)))), capturedAt: iso(at(1)) });
    }
  });
  [["A", 24100, 610, 6, 3.1, 4.3, 312], ["B", 12800, 240, 4, 2.4, 4.1, 188], ["C", 8900, 90, 2, 1.9, 3.9, 96]].forEach(([letter, followers, delta, perWeek, er, rating, reviews], i) =>
    add("competitors", `demo_comp_${i}`, { id: `demo_comp_${i}`, brandId, name: `Sample Builder ${letter}`, handle: `@sample.builder.${letter.toLowerCase()}`, followers, followerDelta30d: delta, postsPerWeek: perWeek, avgEngagementRate: er, topFormat: i ? "carousel" : "reel", estimatedAdSpend30d: 400000 - i * 120000, rating, reviewCount: reviews }));

  const COMMENTS = [["instagram", "comment", "What is the price of the 300 sq. yard villa?", true], ["instagram", "dm", "Can we visit this Sunday?", true], ["facebook", "comment", "Beautiful elevation!", false], ["youtube", "comment", "Please show the upstairs bedrooms too.", false], ["facebook", "dm", "Is there a school nearby?", true], ["instagram", "comment", "Which banks have approved this project?", true], ["linkedin", "comment", "Impressive progress on site.", false], ["instagram", "comment", "I asked for a call last week and nobody rang.", true], ["youtube", "comment", "The drone view is great.", false], ["facebook", "comment", "When is possession?", true]];
  COMMENTS.forEach(([channel, kind, text, isLead], i) => {
    const id = `demo_msg_${i}`, replied = i % 3 === 2;
    add("conversations", id, { id, brandId, channel, kind, author: sample(PEOPLE[(i * 5 + 2) % PEOPLE.length]), text, createdAt: iso(at(i * 0.8 + 0.2)), postId: `demo_post_${i % 6}`, status: replied ? "replied" : "open", sentiment: i === 7 ? "negative" : [2, 6, 8].includes(i) ? "positive" : "neutral", isLead, ...(replied ? { reply: "Thank you! We have sent you the details." } : {}) });
  });

  [["Serenity launch", "Leads", -40, 20], ["Festive season", "Awareness", -10, 25]].forEach(([name, goal, from, to], i) =>
    add("campaigns", `demo_camp_${i}`, { id: `demo_camp_${i}`, brandId, name: sample(name), goal, startDate: day(now + from * DAY), endDate: day(now + to * DAY), color: i ? "#c9a24b" : "#2b59ff" }));

  for (let i = 0; i < 24; i++) {
    const id = `demo_call_${i}`, when = at(i * 1.1 + 0.3), answered = i % 5 !== 4, phone = `+91000000${2000 + i}`, linked = answered && i % 3 === 0 && i / 3 < 6;
    add("voiceCalls", id, {
      id, brandId, executionId: id, agentId: null, status: answered ? "completed" : "no-answer", outcome: answered ? "completed" : "no_answer", direction: i % 3 ? "inbound" : "outbound", from: null, to: null, callerPhone: phone, startedAt: iso(when), durationSec: answered ? int(45, 260) : 0,
      turns: answered ? [{ role: "agent", text: "Hello, thank you for calling Glentree. How can I help?" }, { role: "caller", text: "I want to know the price of a villa." }, { role: "agent", text: "Certainly. Villas start on 200 sq. yard plots. Shall I arrange a visit?" }, { role: "caller", text: i % 2 ? "Yes, on Saturday." : "Please send the details first." }] : [],
      transcript: null, summary: answered ? "Sample call. Asked about villa prices and a site visit." : null, recordingUrl: null, extracted: {}, cost: null, customerId: null, leadId: linked ? `led_test_${i / 3 + 4}` : null, leadCreated: linked, intent: answered ? (i % 2 ? "interested" : "callback") : "none", finalisedAt: iso(when), createdAt: iso(when), updatedAt: iso(when),
    });
  }

  for (const [collection, rows] of Object.entries(opsRows)) for (const r of rows) add(collection, r.id, r);
  return out;
}

/** Sales queue, loans, contacts and ideas: the local test seeder already writes these. */
function opsRows(brandId) {
  const dir = mkdtempSync(join(tmpdir(), "demo-data-"));
  try {
    mkdirSync(join(dir, ".data"));
    writeFileSync(join(dir, ".data", "db.json"), JSON.stringify({ workspaces: [{ id: "none" }], brands: [{ id: brandId }] }));
    execFileSync(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), "seed-test-data.mjs")], { cwd: dir, env: process.env, stdio: ["ignore", "ignore", "inherit"] });
    const text = readFileSync(join(dir, ".data", "db.json"), "utf8")
      .replace(/"name":(\s*)"\[TEST\] ([^"]+)"/g, '"name":$1"$2 (Sample)"')
      .replace(/\[TEST\] /g, "").replace(/\+9155500/g, "+9100000")
      .replace(/Seeded test record — safe to delete\./g, "Sample record for demos.").replace(/Seeded test record/g, "Sample record").replace(/Seeded case — not a real application\./g, "Sample case, not a real application.")
      .replace(/"TEST"/g, '"Sample"').replace(/\bTEST[-/]/g, "SAMPLE-");
    const db = JSON.parse(text);
    return Object.fromEntries(Object.entries(db).filter(([k, v]) => Array.isArray(v) && !["workspaces", "brands"].includes(k)));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/* ----------------------------------------------------------------------- run */

// Children first when removing.
const TABLES = ["villa_broadcasts", "villa_handoffs", "villa_touchpoints", "villa_questions", "villa_objections", "villa_activities", "villa_tasks", "villa_follow_ups", "villa_payments", "villa_bookings", "villa_site_visits", "villa_messages", "villa_conversations", "villa_leads", "villa_campaigns", "villa_team_members"];
const RANGE = `id=gte.${ID_FROM}&id=lte.${ID_TO}`;

async function clear() {
  // What the app itself wrote about a sample lead goes with the lead (on delete cascade).
  for (const table of TABLES) await api(`${table}?${RANGE}`, { method: "DELETE", headers: { Prefer: "return=minimal" } });
  // Kept as "deleted" markers, not removed: another server would put a missing row back.
  await api(`villa_app_records?data->>seedTag=eq.${TAG}&deleted=eq.false`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ deleted: true, updated_at: iso(Date.now()) }) });
}

const inserts = async (table, rows, query = "") => {
  for (let i = 0; i < rows.length; i += 200) {
    await api(`${table}${query}`, { method: "POST", headers: { Prefer: "return=minimal,resolution=merge-duplicates" }, body: JSON.stringify(rows.slice(i, i + 200)) });
  }
};

if (mode === "clear") {
  await clear();
  console.log("All sample data removed.");
} else {
  const brand = (await api("villa_app_records?select=id&collection=eq.brands&deleted=eq.false&limit=1"))[0]?.id;
  if (!brand) throw new Error("No brand in this database yet.");
  const types = await api("villa_types?select=id,name,price_inr,project_id,bedrooms&is_active=eq.true&price_inr=gt.0&order=name");
  if (!types.length) throw new Error("No villa types with a price in this database yet.");
  const tables = customerRows(types), records = appRecords(brand, opsRows(brand));
  const counts = {};
  for (const r of records) counts[r.collection] = (counts[r.collection] ?? 0) + 1;
  console.table(Object.fromEntries([...Object.entries(tables).map(([k, v]) => [k, v.length]), ...Object.entries(counts)]));
  if (mode === "plan") console.log("Nothing was written.");
  else {
    await clear();
    for (const table of [...TABLES].reverse()) await inserts(table, tables[table]);
    const updated_at = iso(Date.now());
    await inserts("villa_app_records", records.map((r) => ({ ...r, updated_at })), "?on_conflict=collection,id");
    console.log("Sample data added.");
  }
}
