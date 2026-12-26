import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { runTick } from "@/lib/engine/publisher";
import { guard } from "@/lib/auth/guard";
import { requireWorkerSecret } from "@/lib/auth/session";
import { apiError } from "@/lib/auth/http";

/**
 * Send whatever is due. Three callers, each proving itself its own way:
 * the clock (Authorization: Bearer CRON_SECRET), a worker (WORKER_SECRET), and
 * a signed-in person pressing "Send due posts now" (marketing.publish).
 */
export const maxDuration = 300;

function fromClock(req: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;
  const digest = (v: string) => crypto.createHash("sha256").update(v).digest();
  return crypto.timingSafeEqual(digest(req.headers.get("authorization") ?? ""), digest(`Bearer ${secret}`));
}

async function handle(req: Request, allowSession: boolean) {
  if (!fromClock(req)) {
    const claimsWorker = req.headers.has("x-worker-secret") || new URL(req.url).searchParams.has("secret");
    if (claimsWorker || !allowSession) {
      try {
        await requireWorkerSecret(req);
      } catch (e) {
        return apiError(e);
      }
    } else {
      const denied = await guard("marketing.publish");
      if (denied) return denied;
    }
  }
  try {
    return NextResponse.json({ ok: true, ...(await runTick()) });
  } catch (e) {
    return apiError(e);
  }
}

export const POST = (req: Request) => handle(req, true);
/** No session here: a link someone else sent must not be able to publish. */
export const GET = (req: Request) => handle(req, false);
