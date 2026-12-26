import { readBody } from "@/lib/api-body";
import { requirePermission, assertBrandAccess, actorLabel } from "@/lib/auth/session";
import { apiError, apiFail, apiOk } from "@/lib/auth/http";
import { mutate, read } from "@/lib/db";
import { logActivity } from "@/lib/engine/publisher";
import { canDo, replyToComment } from "@/lib/platforms/post-actions";
import { channelMeta } from "@/lib/platforms/registry";
import { plainError } from "@/lib/plain-error";
import { freshConnection } from "@/lib/platforms/refresh";

/** Answer a comment on the network it came from, and only then mark it replied. */
export async function POST(req: Request) {
  try {
    const session = await requirePermission("marketing.publish");
    const { conversationId, text } = ((await readBody(req)) as unknown) as { conversationId?: string; text?: string };
    const reply = text?.trim();
    if (!reply) return apiFail("Write a reply first.", 422);
    if (reply.length > 2000) return apiFail("That reply is too long.", 422);
    const c = read().conversations.find((x) => x.id === conversationId);
    if (!c) return apiFail("That comment no longer exists.", 404);
    assertBrandAccess(session, c.brandId);
    const row = read().connections.find((x) => x.brandId === c.brandId && x.channel === c.channel);
    const conn = row ? await freshConnection(row.id) : undefined;
    if (!canDo("reply", c.channel, conn)) return apiFail("Replies cannot be sent from here for this account yet. Answer it in the network's own app.", 409);
    try {
      await replyToComment(c.channel, { id: conn!.id, externalId: conn!.externalId, accessToken: conn!.accessToken, handle: conn!.handle }, c.id.replace(/^(ig|fb|yt)_/, ""), reply);
    } catch (e) {
      console.error(`[reply] ${c.channel}: ${(e as Error).message}`);
      return apiFail(`The reply was not sent. ${plainError((e as Error).message, channelMeta(c.channel).label, "reply")}`, 502);
    }
    mutate((d) => {
      const x = d.conversations.find((y) => y.id === c.id);
      if (x) Object.assign(x, { status: "replied", reply });
    });
    logActivity(c.brandId, "engagement", `Replied to ${c.author} on ${c.channel}`, actorLabel(session));
    return apiOk({});
  } catch (e) {
    return apiError(e);
  }
}
