import { dropSampleAccount } from "@/lib/sample";
import { plainError } from "@/lib/plain-error";
import crypto from "node:crypto";
import { operatorText } from "@/lib/whitelabel";
import { NextResponse } from "next/server";
import { mutate, read, resolveBrandId } from "@/lib/db";
import { specFor } from "@/lib/platforms/oauth";
import { CHANNEL_ORDER, channelMeta } from "@/lib/platforms/registry";
import { logActivity } from "@/lib/engine/publisher";
import type { ChannelId } from "@/lib/types";
import { guard } from "@/lib/auth/guard";
import { actorLabel, getSession } from "@/lib/auth/session";
import { STATE_COOKIE, VERIFIER_COOKIE } from "@/lib/platforms/connect-cookies";
import { uid } from "@/lib/ids";
import { isUploadPostConfigured } from "@/lib/uploadpost/client";
import { UPLOAD_POST_PLATFORM, uploadPostExternalId, uploadPostLinkedAccount } from "@/lib/uploadpost/connections";

/**
 * Connect / reconnect / disconnect a channel.
 *
 * In live mode this returns the provider's authorize URL for the browser to
 * follow; the callback exchanges the code and stores the token server-side.
 * There is no second path: a connection can only come from a real OAuth grant,
 * so an unconfigured deployment is told what it is missing rather than being
 * handed an account that does not exist.
 */
export async function POST(req: Request) {
  try {
    const denied = await guard("workflows.manage");
    if (denied) return denied;

    const actor = actorLabel(await getSession());
    
    let body: { brandId?: string; channel: ChannelId; action?: "connect" | "disconnect" | "reconnect" };
    try {
      body = ((await req.json()) ?? {}) as typeof body;
    } catch {
      return NextResponse.json({ ok: false, error: "The request body must be JSON." }, { status: 400 });
    }
    
    if (!body.channel) {
      return NextResponse.json({ ok: false, error: "channel is required." }, { status: 400 });
    }
    
    if (!CHANNEL_ORDER.includes(body.channel)) {
      return NextResponse.json({ ok: false, error: "Unknown channel." }, { status: 400 });
    }
    
    const db = read();
    const brandId = resolveBrandId(db, body.brandId);
    
    const { getSession: getSess, assertBrandAccess } = require("@/lib/auth/session");
    const session = await getSess();
    if (session) assertBrandAccess(session, brandId);
    
    const spec = specFor(body.channel);
    const meta = channelMeta(body.channel);

    if (body.action === "disconnect") {
      mutate((d) => {
        const c = d.connections.find((x) => x.brandId === brandId && x.channel === body.channel);
        if (c) {
          c.status = "disconnected";
          c.accessToken = undefined;
          c.refreshToken = undefined;
          c.lastError = undefined;
        }
      });
      logActivity(brandId, "connection", `${meta.label} disconnected`, actor);
      return NextResponse.json({ ok: true, status: "disconnected" });
    }

    const missingEnv = (spec?.envVars ?? []).filter((v) => !process.env[v]);

    if (UPLOAD_POST_PLATFORM[body.channel] && isUploadPostConfigured()) {
      const linked = await uploadPostLinkedAccount(body.channel);
      if (linked) {
        const raw = linked.handle || linked.display_name || body.channel;
        const handle = raw.startsWith("@") || /\s/.test(raw) ? raw : `@${raw}`;
        const externalId = uploadPostExternalId(body.channel);
        const now = new Date().toISOString();
        mutate((d) => {
          dropSampleAccount(d, brandId, body.channel);
          const existing = d.connections.find((x) => x.brandId === brandId && x.channel === body.channel);
          if (existing) {
            Object.assign(existing, { status: "connected", externalId, handle, accessToken: undefined, refreshToken: undefined, tokenExpiresAt: undefined, lastError: undefined, connectedAt: now, scopes: ["upload-post"] });
          } else {
            d.connections.push({
              id: uid("con"),
              brandId,
              channel: body.channel,
              handle,
              externalId,
              status: "connected",
              scopes: ["upload-post"],
              avatarColor: meta.color,
              followers: 0,
              connectedAt: now,
            });
          }
        });
        logActivity(brandId, "connection", `${meta.label} connected via the publishing connector (${handle})`, actor);
        return NextResponse.json({ ok: true, status: "connected", via: "upload_post", handle });
      }
      if (missingEnv.length) {
        return NextResponse.json(
          {
            ok: false,
            // Operator detail (which variables, which publishing profile) is
            // redacted for clients; the status the caller acts on is unchanged.
            error: operatorText(
              `${meta.label} is not linked on your Upload-Post account (profile "${process.env.UPLOAD_POST_USER ?? "default"}"). Link it at upload-post.com and connect again, or set ${missingEnv.join(", ")} for the native sign-in.`,
            ),
            missingEnv,
          },
          { status: 400 },
        );
      }
    }

    if (process.env.PLATFORM_DRIVER === "live") {
      if (missingEnv.length) {
        return NextResponse.json(
          { ok: false, error: operatorText(`Missing configuration: ${missingEnv.join(", ")}`), missingEnv },
          { status: 400 },
        );
      }
      if (!spec) {
        return NextResponse.json(
          { ok: false, error: `${meta.label} has no connect flow in this build yet.` },
          { status: 400 },
        );
      }

      const redirect = `${new URL(req.url).origin}/api/connections/callback?channel=${body.channel}&brand=${brandId}`;
      const state = crypto.randomBytes(32).toString("base64url");
      // X only hands the token to whoever holds the secret half of this pair, so
      // the secret stays in this browser's cookie and never appears in the link.
      const verifier = crypto.randomBytes(48).toString("base64url");
      const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
      const authorize = spec
        .authorizeUrl(redirect)
        .replace("code_challenge=challenge&code_challenge_method=plain", `code_challenge=${challenge}&code_challenge_method=S256`);
      const res = NextResponse.json({
        ok: true,
        authorizeUrl: `${authorize}&state=${state}`,
        scopes: spec.scopes,
      });
      res.cookies.set(STATE_COOKIE, state, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: 600,
      });
      res.cookies.set(VERIFIER_COOKIE, verifier, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: 600,
      });
      return res;
    }

    const setup = !spec
      ? `${meta.label} has no connect flow in this build yet.`
      : missingEnv.length
        ? operatorText(`${meta.label} is not configured. Set ${missingEnv.join(", ")} and PLATFORM_DRIVER=live in .env, then connect again.`)
        : `${meta.label} credentials are set, but PLATFORM_DRIVER is "${process.env.PLATFORM_DRIVER ?? "mock"}". Set PLATFORM_DRIVER=live to run the real sign-in.`;

    return NextResponse.json({ ok: false, error: setup, missingEnv }, { status: 400 });
  } catch (error) {
    if (error instanceof Error) {
      return NextResponse.json({ ok: false, error: (error as { status?: number }).status ? error.message : "That could not be saved. Try again." }, { status: (error as any).status || 500 });
    }
    return NextResponse.json({ ok: false, error: "Internal server error" }, { status: 500 });
  }
}

export async function GET(req: Request) {
  try {
    const denied = await guard("workflows.manage");
    if (denied) return denied;

    const url = new URL(req.url);
    const db = read();
    const brandId = resolveBrandId(db, url.searchParams.get("brand"));
    
    const { getSession: getSess, assertBrandAccess } = require("@/lib/auth/session");
    const session = await getSess();
    if (session) assertBrandAccess(session, brandId);

    const connections = db.connections
      .filter((c) => !brandId || c.brandId === brandId)
      .map((c) => ({
        id: c.id,
        brandId: c.brandId,
        channel: c.channel,
        handle: c.handle,
        externalId: c.externalId,
        status: c.status,
        scopes: c.scopes,
        avatarColor: c.avatarColor,
        followers: c.followers,
        connectedAt: c.connectedAt,
        lastSyncedAt: c.lastSyncedAt,
        lastError: c.lastError && plainError(c.lastError, channelMeta(c.channel).label, "account"),
      }));

    return NextResponse.json({ ok: true, connections });
  } catch (error) {
    if (error instanceof Error) {
      return NextResponse.json({ ok: false, error: (error as { status?: number }).status ? error.message : "That could not be saved. Try again." }, { status: (error as any).status || 500 });
    }
    return NextResponse.json({ ok: false, error: "Internal server error" }, { status: 500 });
  }
}

