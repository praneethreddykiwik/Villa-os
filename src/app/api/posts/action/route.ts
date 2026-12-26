import { NextResponse } from "next/server";
import { mutate, read } from "@/lib/db";
import { flush } from "@/lib/durable";
import { logActivity, runTick } from "@/lib/engine/publisher";
import { approve, isSending, requeue } from "@/lib/engine/posts";
import { canDo, editPost, readNumbers, removePost } from "@/lib/platforms/post-actions";
import { freshConnection } from "@/lib/platforms/refresh";
import { channelMeta } from "@/lib/platforms/registry";
import { plainError } from "@/lib/plain-error";
import type { Post } from "@/lib/types";
import { guard } from "@/lib/auth/guard";
import { actorLabel, assertBrandAccess, getSession } from "@/lib/auth/session";

/** One-press actions on a single post. */
export const maxDuration = 300;

type Action = "publish_now" | "retry" | "approve" | "request_changes" | "take_down" | "edit_live" | "numbers";
const refuse = (error: string, status: number) => NextResponse.json({ ok: false, error }, { status });

export async function POST(req: Request) {
  const denied = await guard("marketing.publish");
  if (denied) return denied;
  const session = await getSession();
  if (!session) return refuse("Sign in to continue.", 401);
  const input = (await req.json().catch(() => null)) as { postId?: string; action?: Action; connectionId?: string; text?: string } | null;
  const post = read().posts.find((p) => p.id === input?.postId);
  if (!input || !post) return refuse("That post no longer exists.", 404);
  try {
    assertBrandAccess(session, post.brandId);
  } catch {
    return refuse("That post no longer exists.", 404);
  }
  const actor = actorLabel(session);
  const change = (fn: (p: Post) => void) =>
    mutate((d) => {
      const p = d.posts.find((x) => x.id === post.id);
      if (p) fn(p);
    });
  const answer = async (message: string) => {
    if (!(await flush())) return refuse("That could not be saved. Please try again.", 503);
    return NextResponse.json({ ok: true, message, post: read().posts.find((p) => p.id === post.id) });
  };

  switch (input.action) {
    case "approve":
    case "request_changes": {
      if (post.status !== "needs_approval") return refuse("That post is not waiting for approval.", 409);
      const decision = input.action === "approve" ? "approved" : "changes_requested";
      change((p) => approve(p, session.fullName, decision, input.text));
      logActivity(post.brandId, "approval", `${decision === "approved" ? "Approved" : "Asked for changes to"} "${post.caption.slice(0, 40)}"`, actor);
      return answer(decision === "approved" ? "Approved. It will go out on time." : "Sent back as a draft.");
    }

    case "publish_now":
    case "retry": {
      if (isSending(post)) return refuse("That post is being sent right now.", 409);
      if (post.status === "needs_approval" || post.status === "draft") return refuse("Finish the draft or approve it first.", 409);
      if (!post.targets.some((t) => !t.externalId)) return refuse("That post is already out everywhere.", 409);
      change((p) => void requeue(p));
      const result = await runTick({ postId: post.id });
      if (result.busy) return answer("Other posts are being sent. This one is next.");
      logActivity(post.brandId, "publish", `Sent "${post.caption.slice(0, 40)}" by hand: ${result.published} out, ${result.failed} failed`, actor);
      return answer(
        result.failed + result.deferred === 0
          ? `Published to ${result.published} account${result.published === 1 ? "" : "s"}.`
          : `${result.published} published, ${result.failed + result.deferred} did not go out. The reason is shown next to each account.`,
      );
    }

    case "take_down":
    case "edit_live":
    case "numbers": {
      const kind = input.action === "take_down" ? "remove" : input.action === "edit_live" ? "edit" : "numbers";
      const targets = post.targets.filter((t) => t.externalId && (!input.connectionId || t.connectionId === input.connectionId));
      const text = input.text?.trim() ?? "";
      if (kind === "edit" && !text) return refuse("Write the new text.", 422);
      let done = 0;
      const problems: string[] = [];
      for (const t of targets) {
        const conn = await freshConnection(t.connectionId);
        if (!canDo(kind, t.channel, conn)) {
          if (kind !== "numbers") problems.push(`${channelMeta(t.channel).label}: do this in the network's own app.`);
          continue;
        }
        const account = { id: conn!.id, externalId: conn!.externalId, accessToken: conn!.accessToken, handle: conn!.handle };
        try {
          if (kind === "remove") {
            await removePost(t.channel, account, t.externalId!);
            change((p) => { p.targets = p.targets.filter((x) => x.connectionId !== t.connectionId); });
          } else if (kind === "edit") {
            await editPost(t.channel, account, t.externalId!, text, post.mediaIds.length > 0);
            change((p) => { const x = p.targets.find((y) => y.connectionId === t.connectionId); if (x) x.caption = text; });
          } else {
            const metrics = await readNumbers(t.channel, account, t.externalId!);
            change((p) => { const x = p.targets.find((y) => y.connectionId === t.connectionId); if (x) x.metrics = metrics; });
          }
          done += 1;
        } catch (e) {
          console.error(`[posts] ${kind} ${t.channel} ${post.id}: ${(e as Error).message}`);
          problems.push(plainError((e as Error).message, channelMeta(t.channel).label));
        }
      }
      // Removed from every network: nothing left for the calendar to show.
      if (kind === "remove" && done) mutate((d) => { d.posts = d.posts.filter((p) => p.id !== post.id || p.targets.length > 0); });
      if (kind !== "numbers" && done) logActivity(post.brandId, "publish", `${kind === "remove" ? "Took down" : "Corrected"} "${post.caption.slice(0, 40)}" on ${done} account(s)`, actor);
      if (!done && problems.length) return refuse(problems.join(" "), 409);
      const what = kind === "remove" ? "Taken down" : kind === "edit" ? "Corrected" : "Numbers updated";
      return answer(done ? `${what} on ${done} account${done === 1 ? "" : "s"}.${problems.length ? ` ${problems.join(" ")}` : ""}` : "These accounts do not share numbers here yet.");
    }

    default:
      return refuse("Unknown action.", 400);
  }
}
