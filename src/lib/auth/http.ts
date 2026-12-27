import { NextResponse } from "next/server";
import { AuthError } from "./session";

/** Answers carry customers' details: no browser, proxy or shared machine keeps a copy. */
const PRIVATE = { "Cache-Control": "private, no-store" };

/**
 * Uniform API error handling.
 *
 * Clients get a short message and a correlation id. Stack traces, SQL and
 * library versions stay on the server — leaking them hands an attacker the
 * schema and the dependency list for free.
 */
export function apiError(e: unknown): NextResponse {
  if (e instanceof AuthError) {
    return NextResponse.json({ ok: false, error: e.message }, { status: e.status, headers: PRIVATE });
  }
  const id = crypto.randomUUID();
  console.error(`[api:${id}]`, e instanceof Error ? e.stack : e);
  return NextResponse.json(
    { ok: false, error: "Something went wrong. Quote this reference if you report it.", ref: id },
    { status: 500, headers: PRIVATE },
  );
}

export function apiOk<T extends Record<string, unknown>>(data: T, status = 200): NextResponse {
  return NextResponse.json({ ok: true, ...data }, { status, headers: PRIVATE });
}

/**
 * A request the caller can fix — wrong file type, too large, malformed body.
 *
 * Separate from `apiError`, which is for faults the caller cannot do anything
 * about and which get a correlation id and a log line. The distinction that
 * matters to clients is `ok`: passing a rejection through `apiOk` sets
 * `ok: true` next to an error message and a 4xx status, and every caller in this
 * codebase branches on `!json.ok` — so the rejection reads as a success.
 */
export function apiFail(error: string, status = 400): NextResponse {
  return NextResponse.json({ ok: false, error }, { status, headers: PRIVATE });
}

/**
 * Log a fault and hand back only a reference.
 *
 * For the places that cannot use `apiError` because they render into a
 * redirect or a form response rather than returning JSON. A Supabase error
 * message names tables, columns and constraints; roles below admin reach these
 * screens, so the message stays on the server and the operator quotes the ref.
 */
export function errorRef(e: unknown, scope = "api"): string {
  const ref = crypto.randomUUID();
  console.error(`[${scope}:${ref}]`, e instanceof Error ? e.stack : e);
  return ref;
}
