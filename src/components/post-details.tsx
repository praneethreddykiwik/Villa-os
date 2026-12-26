"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ExternalLink, Loader2, X } from "lucide-react";
import type { CalendarPost } from "./calendar-view";
import { hyderabadNote } from "@/lib/site-time";
import { Badge, Button } from "./ui";

const STATUS: Record<string, { label: string; tone: "neutral" | "good" | "warn" | "bad" | "brand" }> = {
  published: { label: "Published", tone: "good" }, scheduled: { label: "Scheduled", tone: "brand" }, approved: { label: "Scheduled", tone: "brand" },
  needs_approval: { label: "Waiting for approval", tone: "warn" }, failed: { label: "Did not go out", tone: "bad" },
  draft: { label: "Draft", tone: "neutral" }, idea: { label: "Idea", tone: "neutral" }, publishing: { label: "Part published", tone: "warn" },
};
export const postStatus = (s: string) => STATUS[s] ?? { label: s, tone: "neutral" as const };

/** Everything about one post, and everything that can be done with it. */
export function PostDetails({ post, brandId, canPublish, onClose }: { post: CalendarPost; brandId: string; canPublish: boolean; onClose: () => void }) {
  const router = useRouter();
  const ref = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirm, setConfirm] = useState<"delete" | "take_down" | null>(null);
  const [edit, setEdit] = useState<string | null>(null);

  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);

  async function run(action: string, extra: Record<string, unknown> = {}) {
    setBusy(action);
    setNote(null);
    setConfirm(null);
    try {
      const res = await fetch(action === "delete" ? "/api/posts" : "/api/posts/action", {
        method: action === "delete" ? "DELETE" : "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ postId: post.id, action, ...extra }),
      });
      const json = await res.json().catch(() => ({}));
      const ok = res.ok && Boolean(json.ok);
      router.refresh();
      if (ok && (action === "delete" || !json.post)) return onClose();
      if (ok) setEdit(null);
      setNote({ ok, text: json.message ?? json.error ?? (ok ? "Done." : "That did not work. Please try again.") });
    } catch {
      setNote({ ok: false, text: "The connection dropped. Open the post again to see what happened." });
    } finally {
      setBusy(null);
    }
  }

  const status = postStatus(post.status);
  const live = post.channels.filter((c) => c.out);
  const waiting = post.channels.some((c) => !c.out);
  const label = (action: string, text: string) => <>{busy === action && <Loader2 size={14} className="animate-spin" />}{text}</>;

  return (
    <dialog
      ref={ref} onClose={onClose} aria-labelledby="post-details-title"
      onClick={(e) => { if (e.target === ref.current) ref.current?.close(); }}
      className="m-auto w-[min(560px,calc(100vw-24px))] rounded-[14px] border border-ink-700 bg-ink-900 p-0 text-mist-100 backdrop:bg-black/50"
    >
      <div className="max-h-[85vh] overflow-y-auto p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="post-details-title" className="text-[17px] font-semibold">
              {new Date(post.scheduledAt).toLocaleString("en-IN", { weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" })}
              <span className="font-normal text-mist-400">{hyderabadNote(post.scheduledAt)}</span>
            </h2>
            <Badge tone={status.tone} className="mt-1.5">{status.label}</Badge>
          </div>
          <button type="button" aria-label="Close" onClick={() => ref.current?.close()} className="grid h-9 w-9 place-items-center rounded-lg text-mist-300 hover:bg-ink-800"><X size={18} /></button>
        </div>

        <p className="mt-4 whitespace-pre-wrap text-[15px] leading-relaxed text-mist-200">{post.caption || "No text"}</p>

        <ul className="mt-4 divide-y divide-ink-700 border-y border-ink-700">
          {post.channels.map((c, i) => (
            <li key={i} className="py-2.5 text-[14px]">
              <div className="flex flex-wrap items-center gap-2">
                <span className="h-2 w-2 rounded-full" style={{ background: c.color }} />
                <span className="font-medium">{c.label}</span>
                <span className="text-mist-400">{c.handle}</span>
                <span className="ml-auto">
                  {c.link
                    ? <a href={c.link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-brand-400 hover:underline">Open <ExternalLink size={13} /></a>
                    : <span className="text-mist-400">{c.out ? "Published" : postStatus(c.status).label}</span>}
                </span>
              </div>
              {c.numbers && <p className="tnum mt-1 text-[13px] text-mist-300">{c.numbers}</p>}
              {c.error && <p className="mt-1 text-[13px] text-bad-400">{c.error}</p>}
            </li>
          ))}
          {!post.channels.length && <li className="py-2.5 text-[14px] text-mist-400">No account chosen yet.</li>}
        </ul>

        {note && <p role="status" className={`mt-3 text-[14px] ${note.ok ? "text-good-400" : "text-bad-400"}`}>{note.text}</p>}

        {edit !== null && (
          <div className="mt-4">
            <label className="block text-[13px] font-medium text-mist-300">
              New text
              <textarea value={edit} onChange={(e) => setEdit(e.target.value)} rows={5} className="mt-1 w-full rounded-[9px] border border-ink-700 bg-ink-850 px-3 py-2 text-[15px] text-mist-100 outline-none focus:border-brand-500" />
            </label>
            <div className="mt-2 flex gap-2">
              <Button size="sm" disabled={busy !== null} onClick={() => run("edit_live", { text: edit })}>{label("edit_live", "Save on the networks")}</Button>
              <Button size="sm" variant="secondary" onClick={() => setEdit(null)}>Cancel</Button>
            </div>
          </div>
        )}

        {confirm ? (
          <div className="mt-4 rounded-[9px] border border-bad-500/40 bg-bad-500/10 p-3">
            <p className="text-[14px]">
              {confirm === "take_down"
                ? "This removes the post from the networks for everyone, with its likes and comments. It cannot be undone."
                : live.length ? "This only removes it from the calendar. It stays live on the networks." : "This deletes the post. It will not go out."}
            </p>
            <div className="mt-2.5 flex gap-2">
              <Button size="sm" variant="danger" onClick={() => run(confirm)}>{confirm === "take_down" ? "Take it down" : "Delete"}</Button>
              <Button size="sm" variant="secondary" onClick={() => setConfirm(null)}>Keep it</Button>
            </div>
          </div>
        ) : canPublish && edit === null && (
          <div className="mt-5 flex flex-wrap gap-2">
            {post.status === "needs_approval" && <>
              <Button size="sm" disabled={busy !== null} onClick={() => run("approve")}>{label("approve", "Approve")}</Button>
              <Button size="sm" variant="secondary" disabled={busy !== null} onClick={() => run("request_changes")}>{label("request_changes", "Send back")}</Button>
            </>}
            {["scheduled", "approved", "failed", "publishing"].includes(post.status) && waiting && (
              <Button size="sm" disabled={busy !== null} onClick={() => run("publish_now")}>{label("publish_now", post.status === "failed" ? "Try again" : "Publish now")}</Button>
            )}
            {post.status !== "published" && <Link href={`/compose?brand=${brandId}&post=${post.id}`}><Button size="sm" variant="secondary">Edit</Button></Link>}
            {live.length > 0 && <Button size="sm" variant="secondary" disabled={busy !== null} onClick={() => run("numbers")}>{label("numbers", "Update numbers")}</Button>}
            {live.some((c) => c.canEdit) && <Button size="sm" variant="secondary" disabled={busy !== null} onClick={() => setEdit(post.caption)}>Correct the text</Button>}
            {live.some((c) => c.canRemove) && <Button size="sm" variant="danger" disabled={busy !== null} onClick={() => setConfirm("take_down")}>{label("take_down", "Take down")}</Button>}
            <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => setConfirm("delete")}>{label("delete", live.length ? "Remove from calendar" : "Delete")}</Button>
          </div>
        )}
      </div>
    </dialog>
  );
}
