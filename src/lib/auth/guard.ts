import { NextResponse } from "next/server";
import { rateLimit } from "../ops/ratelimit";
import { AuthError, getSession, requirePermission, type Permission } from "./session";

/**
 * Route guard that returns a response instead of throwing.
 *
 * Handlers written without try/catch would otherwise turn an authorisation
 * failure into a 500, which both hides the real reason from the user and looks
 * like a bug to whoever is on call. Usage:
 *
 *   const denied = await guard("customers.read");
 *   if (denied) return denied;
 */
export async function guard(...permissions: Permission[]): Promise<NextResponse | null> {
  try {
    await requirePermission(...permissions);
    return null;
  } catch (e) {
    if (e instanceof AuthError) {
      return NextResponse.json({ ok: false, error: e.message }, { status: e.status });
    }
    return NextResponse.json({ ok: false, error: "Authorization failed." }, { status: 403 });
  }
}

/** After guard(), for work that costs money or a lot of time: 40 goes in ten minutes per person. */
export async function tooMany(): Promise<NextResponse | null> {
  const limit = rateLimit(`costly:${(await getSession())?.userId ?? "nobody"}`, { max: 40, windowSeconds: 600 });
  if (limit.allowed) return null;
  return NextResponse.json(
    { ok: false, error: "That is a lot of requests at once. Wait a few minutes, then try again." },
    { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds ?? 60) } },
  );
}
