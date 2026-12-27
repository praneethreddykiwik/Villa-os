import { NextResponse } from "next/server";
import { mutate, read, resolveBrandId } from "@/lib/db";
import { flush } from "@/lib/durable";
import { assertBrandAccess, getSession } from "@/lib/auth/session";
import { suggestSlots } from "@/lib/engine/besttime";
import type { ChannelId } from "@/lib/types";
import { guard } from "@/lib/auth/guard";

export async function GET(req: Request) {
  const denied = await guard("marketing.read");
  if (denied) return denied;

  const url = new URL(req.url);
  const db = read();
  const brandId = resolveBrandId(db, url.searchParams.get("brand"));
  {
    const { getSession, assertBrandAccess } = require("@/lib/auth/session");
    const session = await getSession();
    if (session) assertBrandAccess(session, brandId);
  }
  const channel = (url.searchParams.get("channel") as ChannelId) || undefined;
  const count = Number(url.searchParams.get("count") ?? 5);
  return NextResponse.json({ ok: true, slots: suggestSlots(db, brandId, { count, channel }) });
}

/** Change the fixed posting times. */
export async function PUT(req: Request) {
  const denied = await guard("marketing.publish");
  if (denied) return denied;
  const input = (((await req.json().catch(() => null)) ?? {})) as { brandId?: string; times?: unknown };
  const times = Array.isArray(input.times) ? [...new Set(input.times.map(String))].filter((t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t)).sort() : [];
  if (!times.length || times.length > 12) return NextResponse.json({ ok: false, error: "Add between 1 and 12 posting times." }, { status: 422 });
  const brandId = resolveBrandId(read(), input.brandId ?? null);
  const session = await getSession();
  try {
    if (session) assertBrandAccess(session, brandId);
  } catch {
    return NextResponse.json({ ok: false, error: "You cannot change this brand." }, { status: 403 });
  }
  mutate((d) => {
    const b = d.brands.find((x) => x.id === brandId);
    if (b) b.postingTimes = times;
  });
  if (!(await flush())) return NextResponse.json({ ok: false, error: "The times could not be saved. Please try again." }, { status: 503 });
  return NextResponse.json({ ok: true, times });
}
