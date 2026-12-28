import crypto from "node:crypto";
import { adminClient, hasServiceRole, isSupabaseConfigured } from "./supabase/client";
import { adopt, onThrowawayDisk, read } from "./db";
import { keepAlive } from "./background";
import type { Database } from "./types";

/**
 * PERMANENT STORAGE FOR THE JSON STORE
 *
 * On the live host the store is a file in /tmp, which is thrown away whenever
 * the server is recycled. Scheduled posts, connected accounts, the media list
 * and the board went with it. This mirrors every row into one Postgres table
 * (supabase/villa_app_records.sql) and leaves `read()` / `mutate()` as they are.
 *
 *  - `hydrate()` pulls rows changed since the last pull. Pages and guarded API
 *    routes await it before they read.
 *  - `mutate()` schedules a flush of only the rows that differ, so two servers
 *    editing different posts never overwrite each other.
 *  - A deleted row is kept as a marker, otherwise another server would put it back.
 *  - Access tokens are encrypted before they leave the process.
 *
 * Switched off when OPS_DATA_DIR names a folder that works (tests, isolated
 * demos, a developer's machine) or DURABLE_STORE=off. A folder the host refuses
 * does not count: the store is in /tmp then, and needs this more than ever. If the table is missing or the database is down the app
 * keeps working from the local file and tries again shortly.
 */

const TABLE = "villa_app_records";
const PAGE = 1000;
/** Re-read a little before the newest row seen: commits can land out of order. */
const OVERLAP_MS = 10_000;
const TIMEOUT_MS = 4_000;
const RETRY_MS = 30_000;

type Row = { collection: string; id: string; data: unknown; deleted: boolean; updated_at?: string };

export interface DurableBackend {
  pull(since: string | null): Promise<Row[]>;
  push(rows: Row[]): Promise<void>;
}

interface State {
  /** key → the JSON both sides last agreed on. */
  base: Map<string, string> | null;
  since: string | null;
  pulledAt: number;
  retryAt: number;
  chain: Promise<unknown>;
  pulling: Promise<void> | null;
  flushQueued: boolean;
  backend: DurableBackend | null;
}

// One state per process, even when a bundler loads this module twice.
const holder = globalThis as unknown as { __villaDurable?: State };
const S: State = (holder.__villaDurable ??= {
  base: null, since: null, pulledAt: 0, retryAt: 0, chain: Promise.resolve(), pulling: null, flushQueued: false, backend: null,
});

export function durableEnabled(): boolean {
  if (S.backend) return true;
  const flag = process.env.DURABLE_STORE?.trim().toLowerCase();
  if (flag === "off") return false;
  if (flag !== "on" && process.env.OPS_DATA_DIR && !onThrowawayDisk()) return false;
  return isSupabaseConfigured() && hasServiceRole();
}

/* ----------------------------------------------------------------- secrets */

const SECRET_FIELDS: Record<string, string[]> = {
  connections: ["accessToken", "refreshToken"],
  webhookSubscribers: ["secret"],
};
const SEALED = "enc:v1:";

function key(): Buffer {
  const source = process.env.DATA_ENCRYPTION_KEY?.trim() || process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || "";
  if (!source) throw new Error("No key available to encrypt stored credentials.");
  return crypto.createHash("sha256").update(`villa-app-records:${source}`).digest();
}

export function seal(plain: string, aad: string): string {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key(), iv);
  c.setAAD(Buffer.from(aad));
  const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return SEALED + Buffer.concat([iv, c.getAuthTag(), body]).toString("base64url");
}

/** Null when the value cannot be opened, e.g. after the key was changed. */
export function unseal(value: string, aad: string): string | null {
  if (!value.startsWith(SEALED)) return value;
  try {
    const raw = Buffer.from(value.slice(SEALED.length), "base64url");
    const d = crypto.createDecipheriv("aes-256-gcm", key(), raw.subarray(0, 12));
    d.setAAD(Buffer.from(aad));
    d.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}

function mapSecrets(row: Row, fn: (v: string, aad: string) => string | null): Row {
  const fields = SECRET_FIELDS[row.collection];
  if (!fields || !row.data || typeof row.data !== "object") return row;
  const data = { ...(row.data as Record<string, unknown>) };
  for (const f of fields) {
    if (typeof data[f] !== "string" || !data[f]) continue;
    const next = fn(data[f] as string, `${row.collection}/${row.id}/${f}`);
    if (next === null) {
      delete data[f];
      if (row.collection === "connections") data.status = "expired";
    } else data[f] = next;
  }
  return { ...row, data };
}

/* -------------------------------------------------------------------- rows */

function rowId(collection: string, item: unknown): string {
  const r = item as Record<string, unknown>;
  if (typeof r?.id === "string" && r.id) return r.id;
  if (collection === "dailyStats") return `${String(r.connectionId)}|${String(r.date)}`;
  return crypto.createHash("sha1").update(JSON.stringify(item)).digest("hex");
}

const k = (collection: string, id: string) => `${collection}\u0000${id}`;

function index(db: Database): Map<string, { collection: string; id: string; json: string; item: unknown }> {
  const out = new Map<string, { collection: string; id: string; json: string; item: unknown }>();
  for (const [collection, value] of Object.entries(db)) {
    if (!Array.isArray(value)) continue;
    for (const item of value) {
      const id = rowId(collection, item);
      out.set(k(collection, id), { collection, id, json: JSON.stringify(item), item });
    }
  }
  return out;
}

/** Called by db.ts the first time a store is loaded, before anything edits it. */
export function rememberBaseline(db: Database): void {
  if (S.base || !durableEnabled()) return;
  S.base = new Map([...index(db)].map(([key, v]) => [key, v.json]));
}

/* ----------------------------------------------------------------- backend */

function supabaseBackend(): DurableBackend {
  const table = () => adminClient().from(TABLE);
  return {
    async pull(since) {
      const rows: Row[] = [];
      for (let from = 0; ; from += PAGE) {
        let q = table().select("collection,id,data,deleted,updated_at");
        if (since) q = q.gt("updated_at", since);
        const { data, error } = await q
          .order("updated_at").order("collection").order("id")
          .range(from, from + PAGE - 1)
          .abortSignal(AbortSignal.timeout(TIMEOUT_MS));
        if (error) throw new Error(error.message);
        rows.push(...((data ?? []) as Row[]));
        if ((data ?? []).length < PAGE) return rows;
      }
    },
    async push(rows) {
      for (let i = 0; i < rows.length; i += 200) {
        const { error } = await table()
          .upsert(rows.slice(i, i + 200), { onConflict: "collection,id" })
          .abortSignal(AbortSignal.timeout(TIMEOUT_MS * 2));
        if (error) throw new Error(error.message);
      }
    },
  };
}

const backend = () => S.backend ?? supabaseBackend();

/** Serialise everything that touches the baseline. */
function enqueue<T>(fn: () => Promise<T>): Promise<T> {
  const next = S.chain.then(fn, fn);
  S.chain = next.catch(() => {});
  return next;
}

function failed(what: string, e: unknown): void {
  S.retryAt = Date.now() + RETRY_MS;
  console.error(`[store] ${what} failed, using the local copy:`, e instanceof Error ? e.message : e);
}

/* -------------------------------------------------------------------- pull */

const MARKER = "_store";
const stamp = (item: unknown) => {
  const r = item as Record<string, unknown>;
  return String(r?.at ?? r?.createdAt ?? "");
};
const NEWEST_FIRST = new Set(["activity", "conversations", "reviews", "webhookDeliveries", "notificationLog"]);

async function pullOnce(): Promise<void> {
  rememberBaseline(read());
  const base = S.base!;
  const first = S.since === null;
  const since = S.since ? new Date(Date.parse(S.since) - OVERLAP_MS).toISOString() : null;
  const rows = (await backend().pull(since)).map((r) => mapSecrets(r, unseal));
  // Read after the wait: a request may have edited the store meanwhile.
  const local = read();
  const mine = index(local);

  const initialised = !first || rows.some((r) => r.collection === MARKER);
  if (!initialised) {
    // Nothing stored yet: what this server holds becomes the first copy. The
    // marker goes last, so a half-finished first copy is simply done again.
    const all = [...mine.values()].map((v) => ({ collection: v.collection, id: v.id, data: v.item, deleted: false }));
    await backend().push(all.map((r) => mapSecrets(r, seal)));
    await backend().push([{ collection: MARKER, id: "initialised", data: { at: new Date().toISOString() }, deleted: false }]);
    S.base = new Map([...mine].map(([key, v]) => [key, v.json]));
    S.since = new Date(Date.now() - OVERLAP_MS).toISOString();
    return;
  }

  const dirty = (key: string) => (mine.get(key)?.json ?? null) !== (base.get(key) ?? null);
  const next = new Map<string, unknown[]>();
  const list = (collection: string) => {
    if (!next.has(collection)) next.set(collection, [...((local as unknown as Record<string, unknown[]>)[collection] ?? [])]);
    return next.get(collection)!;
  };
  const seen = new Set<string>();
  const added = new Set<string>();

  for (const r of rows) {
    if (r.updated_at && (!S.since || r.updated_at > S.since)) S.since = r.updated_at;
    if (r.collection === MARKER) continue;
    const key = k(r.collection, r.id);
    seen.add(key);
    // An edit made here that has not been sent yet wins; it is about to be sent.
    if (dirty(key)) continue;
    const items = list(r.collection);
    const at = items.findIndex((x) => rowId(r.collection, x) === r.id);
    if (r.deleted) {
      if (at >= 0) items.splice(at, 1);
      base.delete(key);
      continue;
    }
    const json = JSON.stringify(r.data);
    if (at >= 0) items[at] = r.data;
    else {
      items.push(r.data);
      added.add(r.collection);
    }
    base.set(key, json);
  }

  // On the first pull the local file is only the starter data. Anything in it
  // that storage does not have was deleted at some point, so it goes.
  if (first) {
    for (const [key, v] of mine) {
      if (seen.has(key) || dirty(key)) continue;
      const items = list(v.collection);
      const at = items.findIndex((x) => rowId(v.collection, x) === v.id);
      if (at >= 0) items.splice(at, 1);
      base.delete(key);
    }
  }

  for (const c of added) {
    const dir = NEWEST_FIRST.has(c) ? -1 : 1;
    next.get(c)!.sort((a, b) => dir * stamp(a).localeCompare(stamp(b)));
  }
  if (next.size) adopt(Object.fromEntries(next) as unknown as Partial<Database>);
}

/** Bring this server up to date. Never throws: a page still renders if storage is down. */
export async function hydrate(opts: { force?: boolean } = {}): Promise<void> {
  if (!durableEnabled()) return;
  const now = Date.now();
  if (now < S.retryAt) return;
  if (!opts.force && now - S.pulledAt < 3_000) return;
  S.pulling ??= enqueue(pullOnce)
    .then(() => { S.pulledAt = Date.now(); })
    .catch((e) => failed("read", e))
    .finally(() => { S.pulling = null; });
  await S.pulling;
}

/* -------------------------------------------------------------------- push */

async function pushOnce(): Promise<void> {
  const base = S.base;
  if (!base) return;
  const mine = index(read());
  const rows: Row[] = [];
  for (const [key, v] of mine) {
    if (base.get(key) !== v.json) rows.push({ collection: v.collection, id: v.id, data: v.item, deleted: false });
  }
  for (const key of base.keys()) {
    if (mine.has(key)) continue;
    const [collection, id] = key.split("\u0000");
    rows.push({ collection, id, data: {}, deleted: true });
  }
  if (!rows.length) return;
  await backend().push(rows.map((r) => (r.deleted ? r : mapSecrets(r, seal))));
  for (const r of rows) {
    const key = k(r.collection, r.id);
    if (r.deleted) base.delete(key);
    else base.set(key, mine.get(key)!.json);
  }
}

/**
 * Send local changes now. Returns false when they are not stored yet, which the
 * publisher treats as "do not post": a post whose claim was not saved could go
 * out twice.
 */
export async function flush(): Promise<boolean> {
  if (!durableEnabled()) return true;
  // Before the first pull there is nothing to compare against, and starter data
  // must not overwrite what is stored.
  if (S.since === null) await hydrate({ force: true });
  if (S.since === null) return false;
  try {
    await enqueue(pushOnce);
    return true;
  } catch (e) {
    failed("save", e);
    return false;
  }
}

/** Called after every `mutate()`. */
export function scheduleFlush(): void {
  if (!durableEnabled() || S.flushQueued) return;
  S.flushQueued = true;
  keepAlive(
    Promise.resolve().then(() => {
      S.flushQueued = false;
      return flush();
    }),
  );
}

/** Tests only. */
export function useBackendForTests(b: DurableBackend | null): void {
  Object.assign(S, { base: null, since: null, pulledAt: 0, retryAt: 0, chain: Promise.resolve(), pulling: null, flushQueued: false, backend: b });
}
