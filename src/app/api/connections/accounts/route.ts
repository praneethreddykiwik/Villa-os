import { dropSampleAccount } from "@/lib/sample";
import { readBody } from "@/lib/api-body";
import { requirePermission } from "@/lib/auth/session";
import { actorLabel } from "@/lib/auth/session";
import { apiError, apiFail, apiOk } from "@/lib/auth/http";
import { mutate, read, resolveBrandId } from "@/lib/db";
import { flush } from "@/lib/durable";
import { logActivity } from "@/lib/engine/publisher";
import { uid } from "@/lib/ids";
import { rateLimit } from "@/lib/ops/ratelimit";
import { metaAccounts, verifyDirect, type FoundAccount } from "@/lib/platforms/accounts";
import { NetworkError } from "@/lib/platforms/http";
import { channelMeta } from "@/lib/platforms/registry";
import type { ChannelId } from "@/lib/types";

/**
 * GET  lists the Facebook Pages and Instagram accounts the company login manages.
 * POST connects one of them, or a Telegram, Discord or Bluesky account.
 * No access token is ever sent to the browser.
 */
export async function GET() {
  try {
    await requirePermission("workflows.manage");
    const used = new Set(read().connections.filter((c) => c.status === "connected").map((c) => `${c.channel}:${c.externalId}`));
    const found = await metaAccounts().catch(() => null);
    if (!found) return apiFail("Your Facebook and Instagram accounts could not be read just now.", 502);
    return apiOk({
      accounts: found.map((a) => ({ channel: a.channel, externalId: a.externalId, handle: a.handle, followers: a.followers, connected: used.has(`${a.channel}:${a.externalId}`) })),
    });
  } catch (e) {
    return apiError(e);
  }
}

export async function POST(req: Request) {
  try {
    const session = await requirePermission("workflows.manage");
    const limit = rateLimit(`connect:${session.userId}`, { max: 15, windowSeconds: 300, lockoutSeconds: 300 });
    if (!limit.allowed) return apiFail("Too many tries. Wait a few minutes.", 429);
    const input = ((await readBody(req)) as unknown) as { brandId?: string; channel?: ChannelId; externalId?: string; secret?: string };
    const channel = input.channel;
    const id = String(input.externalId ?? "").trim();
    if (!channel) return apiFail("Choose a network.", 400);

    let account: FoundAccount | undefined;
    if (channel === "facebook" || channel === "instagram") {
      account = (await metaAccounts()).find((a) => a.channel === channel && a.externalId === id);
      if (!account) return apiFail("That account is not managed by your company login.", 404);
    } else {
      try {
        account = await verifyDirect(channel, id, String(input.secret ?? "").trim());
      } catch (e) {
        const name = channelMeta(channel).label;
        if (!(e instanceof NetworkError)) return apiFail((e as Error).message, 422);
        console.error(`[connect] ${channel}: ${e.message}`);
        return apiFail(e.status === 0 || e.status >= 500 ? `${name} did not answer. Please try again.` : `${name} did not accept those details. Check them and try again.`, 422);
      }
    }

    const brandId = resolveBrandId(read(), input.brandId ?? null);
    const meta = channelMeta(channel);
    const row = {
      handle: account.handle, externalId: account.externalId, accessToken: account.accessToken, followers: account.followers,
      status: "connected" as const, refreshToken: undefined, tokenExpiresAt: undefined, lastError: undefined, scopes: ["publish"], connectedAt: new Date().toISOString(),
    };
    mutate((d) => {
      dropSampleAccount(d, brandId, channel);
      const existing = d.connections.find((c) => c.brandId === brandId && c.channel === channel);
      if (existing) Object.assign(existing, row);
      else d.connections.push({ id: uid("con"), brandId, channel, avatarColor: meta.color, ...row });
    });
    logActivity(brandId, "connection", `${meta.label} connected (${account.handle})`, actorLabel(session));
    if (!(await flush())) return apiFail("Connected, but it could not be saved permanently. Try again in a minute.", 503);
    return apiOk({ handle: account.handle });
  } catch (e) {
    return apiError(e);
  }
}
