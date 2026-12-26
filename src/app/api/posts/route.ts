import { readBody } from "@/lib/api-body";
import { NextResponse } from "next/server";
import { mutate, read, resolveBrandId } from "@/lib/db";
import { flush } from "@/lib/durable";
import { logActivity } from "@/lib/engine/publisher";
import { buildPost, isSending, reschedule, type PostInput } from "@/lib/engine/posts";
import { guard } from "@/lib/auth/guard";
import { actorLabel, assertBrandAccess, getSession, type Session } from "@/lib/auth/session";
import type { Post } from "@/lib/types";

/** Create, change, move, delete and list posts. */

const refuse = (error: string, status: number, errors?: string[]) => NextResponse.json({ ok: false, error, errors }, { status });
const NOT_SAVED = "The post could not be saved. Nothing was scheduled, so please try again.";

async function body<T>(req: Request): Promise<T | null> {
  try {
    const b = await readBody<Record<string, any>>(req);
    return b && typeof b === "object" ? (b as T) : null;
  } catch {
    return null;
  }
}

/** The post, only when this person may see its brand. */
function findPost(session: Session, id: unknown): Post | null {
  const post = read().posts.find((p) => p.id === id);
  if (!post) return null;
  try {
    assertBrandAccess(session, post.brandId);
    return post;
  } catch {
    return null;
  }
}

export async function POST(req: Request) {
  const denied = await guard("marketing.publish");
  if (denied) return denied;
  const session = await getSession();
  if (!session) return refuse("Sign in to continue.", 401);
  const input = await body<PostInput & { brandId?: string }>(req);
  if (!input) return refuse("That request could not be read.", 400);

  // An unknown brand is reported; a missing one falls back like everywhere else.
  // Without this a post could be filed under no brand and never be seen again.
  const db = read();
  const brandId = resolveBrandId(db, input.brandId ?? null);
  if (!brandId) return refuse("No brand is configured to file this post under.", 409);
  if (input.brandId && input.brandId !== brandId) return refuse(`Unknown brand "${input.brandId}".`, 404);
  try {
    assertBrandAccess(session, brandId);
  } catch {
    return refuse("You do not have access to that brand.", 403);
  }

  const built = buildPost(db, brandId, input, session.fullName);
  if (!built.ok) return refuse(built.errors[0], 422, built.errors);
  mutate((d) => void d.posts.push(built.post));
  // A schedule that lives only in this server's memory is not a schedule.
  if (!(await flush())) {
    mutate((d) => { d.posts = d.posts.filter((p) => p.id !== built.post.id); });
    return refuse(NOT_SAVED, 503);
  }
  const verb = built.post.status === "draft" ? "Saved draft" : built.post.status === "needs_approval" ? "Asked for approval of" : "Scheduled";
  logActivity(brandId, "compose", `${verb} "${built.post.caption.slice(0, 40)}" for ${built.post.targets.length} account(s)`, actorLabel(session));
  return NextResponse.json({ ok: true, post: built.post });
}

/** `{postId, scheduledAt}` moves a post. `{postId, content}` replaces what it says. */
export async function PATCH(req: Request) {
  const denied = await guard("marketing.publish");
  if (denied) return denied;
  const session = await getSession();
  if (!session) return refuse("Sign in to continue.", 401);
  const input = await body<{ postId: string; scheduledAt?: string; content?: PostInput }>(req);
  const post = findPost(session, input?.postId);
  if (!input || !post) return refuse("That post no longer exists.", 404);
  if (post.status === "published") return refuse("That post is already out, so it cannot be moved or changed here.", 409);
  if (isSending(post)) return refuse("That post is being sent right now. Try again in a minute.", 409);
  const before = structuredClone(post);

  if (input.content) {
    const built = buildPost(read(), post.brandId, input.content, session.fullName, post);
    if (!built.ok) return refuse(built.errors[0], 422, built.errors);
    mutate((d) => { d.posts = d.posts.map((p) => (p.id === post.id ? built.post : p)); });
  } else {
    const when = new Date(input.scheduledAt ?? "");
    if (Number.isNaN(when.getTime())) return refuse("Choose a date and time.", 422);
    mutate((d) => {
      const p = d.posts.find((x) => x.id === post.id);
      if (p) reschedule(p, when.toISOString());
    });
  }
  if (!(await flush())) {
    mutate((d) => { d.posts = d.posts.map((p) => (p.id === before.id ? before : p)); });
    return refuse(NOT_SAVED, 503);
  }
  return NextResponse.json({ ok: true, post: read().posts.find((p) => p.id === post.id) });
}

/** Removes it from the dashboard. A post that is already out stays on the network. */
export async function DELETE(req: Request) {
  const denied = await guard("marketing.publish");
  if (denied) return denied;
  const session = await getSession();
  if (!session) return refuse("Sign in to continue.", 401);
  const input = await body<{ postId: string }>(req);
  const post = findPost(session, input?.postId);
  if (!post) return refuse("That post no longer exists.", 404);
  if (isSending(post)) return refuse("That post is being sent right now. Try again in a minute.", 409);
  mutate((d) => { d.posts = d.posts.filter((p) => p.id !== post.id); });
  if (!(await flush())) {
    mutate((d) => void d.posts.push(post));
    return refuse("The post could not be deleted. Please try again.", 503);
  }
  logActivity(post.brandId, "compose", `Deleted "${post.caption.slice(0, 40)}"`, actorLabel(session));
  return NextResponse.json({ ok: true });
}

export async function GET(req: Request) {
  const denied = await guard("marketing.read");
  if (denied) return denied;
  const session = await getSession();
  if (!session) return refuse("Sign in to continue.", 401);
  const url = new URL(req.url);
  const brandId = resolveBrandId(read(), url.searchParams.get("brand"));
  try {
    assertBrandAccess(session, brandId);
  } catch {
    return refuse("You do not have access to that brand.", 403);
  }
  const status = url.searchParams.get("status");
  const posts = read().posts.filter((p) => p.brandId === brandId && (!status || p.status === status));
  return NextResponse.json({ ok: true, posts });
}
