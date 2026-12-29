"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, ImagePlus, Loader2, Sparkles, X } from "lucide-react";
import clsx from "clsx";
import type { ChannelId, Post, PostFormat } from "@/lib/types";
import { uploadMedia } from "@/lib/client-upload";
import { hyderabadNote } from "@/lib/site-time";
import { Badge, Button, Card, SectionTitle } from "./ui";

export interface ComposerAccount {
  id: string; channel: ChannelId; label: string; color: string; handle: string; problem: string | null; sample?: boolean;
  captionLimit: number; formats: PostFormat[]; firstComment: boolean;
}
export interface ComposerMedia {
  id: string; kind: "video" | "image"; width: number; height: number; durationSec?: number; url: string | null;
}

const KINDS: Array<{ id: PostFormat; label: string; hint: string }> = [
  { id: "feed", label: "Post", hint: "Text, photos or a video in the feed" },
  { id: "reel", label: "Reel or Short", hint: "One tall video" },
  { id: "story", label: "Story", hint: "Shown for 24 hours, no caption" },
];
const FIELD = "w-full rounded-[9px] border border-ink-700 bg-ink-850 px-3 py-2 text-[15px] text-mist-100 outline-none placeholder:text-mist-500 focus:border-brand-500";

/** A time for <input type="datetime-local">, in this person's own time zone. */
function toInput(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}
const nice = (iso: string) => new Date(iso).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) + hyderabadNote(iso);

export function Composer({
  brandId, accounts, media, canPublish, nextSlot, bestSlots, initialCaption, initialTime, post,
}: {
  brandId: string;
  accounts: ComposerAccount[];
  media: ComposerMedia[];
  canPublish: boolean;
  nextSlot: string;
  bestSlots: Array<{ iso: string; reason: string }>;
  initialCaption: string;
  initialTime?: string;
  post?: Post;
}) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const first = post?.targets[0];
  const [library, setLibrary] = useState(media);
  const [picked, setPicked] = useState<string[]>(post?.mediaIds ?? []);
  const [chosen, setChosen] = useState<string[]>(post?.targets.map((t) => t.connectionId) ?? accounts.filter((a) => !a.problem).map((a) => a.id).slice(0, 1));
  const [kind, setKind] = useState<PostFormat>(() => {
    const f = post?.targets.map((t) => t.format) ?? [];
    return f.includes("story") ? "story" : f.some((x) => x === "reel" || x === "short") ? "reel" : "feed";
  });
  const [caption, setCaption] = useState(post?.caption ?? initialCaption);
  const [own, setOwn] = useState<Record<string, string>>(() => Object.fromEntries((post?.targets ?? []).filter((t) => t.caption).map((t) => [t.connectionId, t.caption!])));
  const [tags, setTags] = useState((post?.hashtags ?? []).map((h) => `#${h}`).join(" "));
  const [comment, setComment] = useState(post?.targets.find((t) => t.firstComment)?.firstComment ?? "");
  const [title, setTitle] = useState(first?.options?.title ?? "");
  const [link, setLink] = useState(first?.options?.link ?? "");
  const [alt, setAlt] = useState(first?.options?.altText ?? "");
  const [partners, setPartners] = useState((first?.options?.collaborators ?? []).join(", "));
  const [when, setWhen] = useState<"now" | "slot" | "pick">(post?.scheduledAt || initialTime ? "pick" : "slot");
  const [time, setTime] = useState(toInput(post?.scheduledAt ?? initialTime ?? nextSlot));
  const [uploading, setUploading] = useState<number | null>(null);
  const [writing, setWriting] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [done, setDone] = useState<{ message: string; ok: boolean } | null>(null);

  const hashtags = useMemo(() => tags.split(/[\s,]+/).map((t) => t.replace(/^#+/, "")).filter(Boolean), [tags]);
  const selected = accounts.filter((a) => chosen.includes(a.id));
  const files = picked.map((id) => library.find((m) => m.id === id)).filter((m): m is ComposerMedia => Boolean(m));
  const has = (c: ChannelId) => selected.some((a) => a.channel === c);
  const length = (text: string) => [text, hashtags.map((h) => `#${h}`).join(" ")].filter(Boolean).join("\n\n").length;
  const tooLong = kind === "story" ? [] : selected.filter((a) => length(own[a.id]?.trim() || caption) > a.captionLimit);
  const tightest = selected.length ? Math.min(...selected.map((a) => a.captionLimit)) : null;

  const flip = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const move = (i: number, by: number) =>
    setPicked((list) => {
      const next = [...list];
      const [x] = next.splice(i, 1);
      next.splice(i + by, 0, x);
      return next;
    });

  async function addFiles(list: FileList) {
    setErrors([]);
    for (const file of Array.from(list)) {
      setUploading(0);
      try {
        const asset = await uploadMedia(file, setUploading);
        setLibrary((l) => [asset, ...l.filter((x) => x.id !== asset.id)]);
        setPicked((p) => [...p, asset.id]);
        if (asset.kind === "video" && asset.height > asset.width && kind === "feed" && picked.length === 0) setKind("reel");
      } catch (e) {
        setErrors([`${file.name}: ${(e as Error).message}`]);
        break;
      }
    }
    setUploading(null);
  }

  async function writeForMe() {
    setWriting(true);
    setErrors([]);
    try {
      const res = await fetch("/api/ai/copy", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ brandId, topic: caption.trim(), format: kind, channels: selected.length ? [selected[0].channel] : ["instagram"] }),
      });
      const json = await res.json();
      const v = json.variants?.[0];
      if (!res.ok || !v?.caption) throw new Error(json.error ?? "No text came back. Try a longer description.");
      setCaption(v.caption);
      if (Array.isArray(v.hashtags) && v.hashtags.length) setTags(v.hashtags.map((h: string) => `#${h.replace(/^#/, "")}`).join(" "));
    } catch (e) {
      setErrors([(e as Error).message]);
    } finally {
      setWriting(false);
    }
  }

  async function save(status: "draft" | "needs_approval" | "scheduled") {
    setBusy(status);
    setErrors([]);
    setDone(null);
    const now = when === "now" && status === "scheduled";
    const at = when === "now" ? new Date() : when === "slot" ? new Date(nextSlot) : time ? new Date(time) : null;
    const content = {
      caption, hashtags, mediaIds: picked, connectionIds: chosen, status,
      format: kind === "feed" && picked.length > 1 ? "carousel" : kind,
      scheduledAt: at && !Number.isNaN(at.getTime()) ? at.toISOString() : undefined,
      perChannelCaptions: Object.fromEntries(Object.entries(own).filter(([id, v]) => chosen.includes(id) && v.trim())),
      firstComment: comment,
      options: { title, link, altText: alt, collaborators: partners.split(",").map((p) => p.trim()).filter(Boolean) },
    };
    try {
      if (when === "pick" && status === "scheduled" && at && at.getTime() < Date.now() - 60_000) throw new Error("That time has already passed. Pick a later one, or choose Now.");
      const res = await fetch("/api/posts", {
        method: post ? "PATCH" : "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(post ? { postId: post.id, content } : { brandId, ...content }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setErrors(json.errors?.length ? json.errors : [json.error ?? "The post could not be saved."]);
        return;
      }
      if (now) {
        const sent = await fetch("/api/posts/action", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ postId: json.post.id, action: "publish_now" }),
        }).then((r) => r.json()).catch(() => null);
        setDone({
          message: sent?.message ?? sent?.error ?? "The post is saved and will go out in a few minutes.",
          ok: sent?.post ? sent.post.status === "published" : false,
        });
        return;
      }
      router.push(`/calendar?brand=${brandId}&post=${json.post.id}`);
      router.refresh();
    } catch (e) {
      setErrors([(e as Error).message]);
    } finally {
      setBusy(null);
    }
  }

  if (!canPublish) {
    return <Card><p className="text-[15px] text-mist-300">Your role can look at posts but not create them. Ask an administrator for publishing access.</p></Card>;
  }
  if (!accounts.length) {
    return (
      <Card>
        <SectionTitle title="Connect an account first" hint="Posts go out on the accounts you connect." />
        <Link href="/connections" className="text-[15px] font-medium text-brand-400 hover:underline">Open connections</Link>
      </Card>
    );
  }
  if (done) {
    return (
      <Card>
        <SectionTitle title={done.ok ? "Your post is out" : "Check your post"} hint={done.message} />
        <div className="flex flex-wrap gap-2">
          <Link href={`/calendar?brand=${brandId}`}><Button>See it in the calendar</Button></Link>
          <Button variant="secondary" onClick={() => window.location.assign(`/compose?brand=${brandId}`)}>Create another</Button>
        </div>
      </Card>
    );
  }

  return (
    <div className="grid items-start gap-5 xl:grid-cols-[1fr_360px]">
      <div className="space-y-5">
        <Card>
          <SectionTitle title="Where" hint="Each account gets its own copy, and one failing never stops the others." />
          <div className="flex flex-wrap gap-2">
            {accounts.map((a) => {
              const on = chosen.includes(a.id);
              return (
                <button
                  key={a.id} type="button" aria-pressed={on} disabled={Boolean(a.problem) && !on}
                  title={a.problem ?? undefined}
                  onClick={() => setChosen((c) => flip(c, a.id))}
                  className={clsx("flex min-h-11 items-center gap-2.5 rounded-[9px] border px-3 py-2 text-left disabled:opacity-50", on ? "border-brand-500 bg-brand-500/10" : "border-ink-700 hover:border-ink-600")}
                >
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: a.color }} />
                  <span className="min-w-0">
                    <span className="block text-[14px] font-medium text-mist-100">{a.label}</span>
                    <span className="block max-w-[180px] truncate text-[13px] text-mist-400">{a.sample ? "Sample account" : a.problem ? "Needs reconnecting" : a.handle}</span>
                  </span>
                </button>
              );
            })}
          </div>
          <div className="mt-4 flex flex-wrap gap-2" role="radiogroup" aria-label="Kind of post">
            {KINDS.map((k) => (
              <button
                key={k.id} type="button" role="radio" aria-checked={kind === k.id} title={k.hint} onClick={() => setKind(k.id)}
                className={clsx("min-h-10 rounded-[9px] border px-3.5 text-[14px] font-medium", kind === k.id ? "border-brand-500 bg-brand-500/10 text-mist-100" : "border-ink-700 text-mist-300 hover:border-ink-600")}
              >
                {k.label}
              </button>
            ))}
          </div>
        </Card>

        <Card>
          <SectionTitle
            title="Photos and video"
            hint={picked.length > 1 ? "Shown in this order" : "Up to 512 MB each"}
            action={
              <Button size="sm" variant="secondary" disabled={uploading !== null} onClick={() => fileRef.current?.click()}>
                {uploading !== null ? <Loader2 size={14} className="animate-spin" /> : <ImagePlus size={14} />}
                {uploading !== null ? `Uploading ${uploading}%` : "Upload"}
              </Button>
            }
          />
          <input
            ref={fileRef} type="file" multiple className="hidden" aria-label="Choose photos or videos"
            accept="video/mp4,video/quicktime,video/webm,image/jpeg,image/png,image/webp"
            onChange={(e) => { if (e.target.files?.length) void addFiles(e.target.files); e.target.value = ""; }}
          />
          {files.length > 0 && (
            <ul className="mb-4 flex flex-wrap gap-2.5">
              {files.map((m, i) => (
                <li key={m.id} className="w-24">
                  <Thumb m={m} />
                  <div className="mt-1 flex justify-between">
                    <IconButton label="Move earlier" disabled={i === 0} onClick={() => move(i, -1)}><ArrowLeft size={14} /></IconButton>
                    <IconButton label="Remove" onClick={() => setPicked((p) => p.filter((x) => x !== m.id))}><X size={14} /></IconButton>
                    <IconButton label="Move later" disabled={i === files.length - 1} onClick={() => move(i, 1)}><ArrowRight size={14} /></IconButton>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {library.some((m) => !picked.includes(m.id)) ? (
            <div className="grid max-h-64 grid-cols-4 gap-2 overflow-y-auto sm:grid-cols-6 lg:grid-cols-8">
              {library.filter((m) => !picked.includes(m.id)).map((m) => (
                <button key={m.id} type="button" aria-label={`Add this ${m.kind}`} onClick={() => setPicked((p) => [...p, m.id])} className="rounded-[9px] outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
                  <Thumb m={m} />
                </button>
              ))}
            </div>
          ) : files.length === 0 && <p className="text-[14px] text-mist-400">Your library is empty. Upload a photo or video, or post text only.</p>}
        </Card>

        {kind !== "story" && (
          <Card>
            <SectionTitle
              title="What it says"
              action={
                <Button size="sm" variant="secondary" disabled={writing || caption.trim().length < 5} onClick={writeForMe} title="Type a few words about the post first">
                  {writing ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />} Write it for me
                </Button>
              }
            />
            <label className="block">
              <span className="sr-only">Caption</span>
              <textarea value={caption} onChange={(e) => setCaption(e.target.value)} rows={6} placeholder="Write your post, or a few words about it" className={clsx(FIELD, "resize-y leading-relaxed")} />
            </label>
            {tightest !== null && (
              <p className={clsx("tnum mt-1.5 text-[13px]", tooLong.length ? "text-bad-400" : "text-mist-400")}>
                {tooLong.length
                  ? `Too long for ${tooLong.map((a) => a.label).join(", ")}. Shorten it, or give them their own text below.`
                  : `${length(caption)} of ${tightest.toLocaleString("en-IN")} characters`}
              </p>
            )}
            <Field label="Hashtags"><input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="#villas #hyderabad" className={FIELD} /></Field>

            {selected.length > 1 && (
              <Extra title="Different text per account" open={Object.values(own).some(Boolean)}>
                {selected.map((a) => (
                  <Field key={a.id} label={`${a.label}, ${a.handle}`}>
                    <textarea rows={3} value={own[a.id] ?? ""} onChange={(e) => setOwn((o) => ({ ...o, [a.id]: e.target.value }))} placeholder="Same as above" className={clsx(FIELD, "resize-y")} />
                  </Field>
                ))}
              </Extra>
            )}
            <Extra title="More options" open={Boolean(comment || title || link || alt || partners)}>
              {selected.some((a) => a.firstComment) && <Field label="First comment" hint="Added right after the post goes out"><input value={comment} onChange={(e) => setComment(e.target.value)} className={FIELD} /></Field>}
              {(has("pinterest")) && <Field label="Title"><input value={title} maxLength={100} onChange={(e) => setTitle(e.target.value)} className={FIELD} /></Field>}
              {(has("facebook") || has("pinterest") || has("threads")) && <Field label="Link" hint="Facebook and Threads show it on text posts"><input type="url" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://" className={FIELD} /></Field>}
              {files.some((m) => m.kind === "image") && <Field label="Photo description" hint="Read aloud to people who cannot see the photo"><input value={alt} onChange={(e) => setAlt(e.target.value)} className={FIELD} /></Field>}
              {has("instagram") && <Field label="Instagram partners" hint="Up to three usernames, separated by commas"><input value={partners} onChange={(e) => setPartners(e.target.value)} className={FIELD} /></Field>}
            </Extra>
          </Card>
        )}
      </div>

      <Card className="h-fit">
        <SectionTitle title="When" />
        <div className="space-y-2" role="radiogroup" aria-label="When to publish">
          <When on={when === "now"} pick={() => setWhen("now")} label="Now" />
          <When on={when === "slot"} pick={() => setWhen("slot")} label="Next open slot" sub={nice(nextSlot)} />
          <When on={when === "pick"} pick={() => setWhen("pick")} label="Pick a time" />
        </div>
        {when === "slot" && canPublish && <Link href={`/calendar?brand=${brandId}#posting-times`} className="mt-2 inline-block text-[13px] text-brand-400 hover:underline">Change posting times</Link>}
        {when === "pick" && (
          <div className="mt-3 space-y-2">
            <label className="block">
              <span className="sr-only">Date and time</span>
              <input type="datetime-local" value={time} onChange={(e) => setTime(e.target.value)} className={FIELD} />
              {time && hyderabadNote(time) && <span className="mt-1 block text-[13px] text-mist-400">Your local time{hyderabadNote(time)}</span>}
            </label>
            {bestSlots.map((s) => (
              <button key={s.iso} type="button" title={s.reason} onClick={() => setTime(toInput(s.iso))} className="block w-full rounded-[9px] border border-dashed border-ink-600 px-3 py-2 text-left text-[13px] text-mist-300 hover:border-brand-500">
                Works well for you: {nice(s.iso)}
              </button>
            ))}
          </div>
        )}

        <div className="mt-5 border-t border-ink-700 pt-4">
          <p className="mb-3 text-[14px] text-mist-300">
            {selected.length ? <>Goes to {selected.map((a) => `${a.label} (${a.handle})`).join(", ")}.</> : "Choose at least one account."}
          </p>
          {errors.length > 0 && (
            <ul role="alert" className="mb-3 space-y-1 rounded-[9px] border border-bad-500/40 bg-bad-500/10 px-3 py-2 text-[14px] text-bad-400">
              {errors.map((e) => <li key={e}>{e}</li>)}
            </ul>
          )}
          <Button className="min-h-11 w-full" disabled={busy !== null || uploading !== null || !selected.length || tooLong.length > 0} onClick={() => save("scheduled")}>
            {busy === "scheduled" && <Loader2 size={15} className="animate-spin" />}
            {when === "now" ? (busy === "scheduled" ? "Publishing" : "Publish now") : "Schedule"}
          </Button>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <Button variant="secondary" disabled={busy !== null || uploading !== null} onClick={() => save("draft")}>Save draft</Button>
            <Button variant="secondary" disabled={busy !== null || uploading !== null || !selected.length || tooLong.length > 0} onClick={() => save("needs_approval")}>Ask approval</Button>
          </div>
        </div>
      </Card>
    </div>
  );
}

function Thumb({ m }: { m: ComposerMedia }) {
  return (
    <span className="relative block aspect-square overflow-hidden rounded-[9px] border border-ink-700 bg-ink-800">
      {m.url && (m.kind === "video"
        ? <video src={`${m.url}#t=0.5`} muted playsInline preload="metadata" className="h-full w-full object-cover" />
        // eslint-disable-next-line @next/next/no-img-element -- short-lived private links cannot go through the image optimiser
        : <img src={m.url} alt="" loading="lazy" className="h-full w-full object-cover" />)}
      {m.kind === "video" && <Badge className="absolute bottom-1 left-1 !px-1.5">{m.durationSec ? `${Math.round(m.durationSec)}s` : "Video"}</Badge>}
    </span>
  );
}

function IconButton({ label, children, ...props }: { label: string; children: React.ReactNode } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" aria-label={label} title={label} className="grid h-7 w-7 place-items-center rounded-md text-mist-300 hover:bg-ink-800 hover:text-mist-100 disabled:opacity-30" {...props}>{children}</button>;
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="mt-3 block">
      <span className="mb-1 block text-[13px] font-medium text-mist-300">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[13px] text-mist-400">{hint}</span>}
    </label>
  );
}

function Extra({ title, open, children }: { title: string; open: boolean; children: React.ReactNode }) {
  return (
    <details open={open || undefined} className="mt-4 border-t border-ink-700 pt-3">
      <summary className="cursor-pointer text-[14px] font-medium text-mist-200">{title}</summary>
      {children}
    </details>
  );
}

function When({ on, pick, label, sub }: { on: boolean; pick: () => void; label: string; sub?: string }) {
  return (
    <button type="button" role="radio" aria-checked={on} onClick={pick} className={clsx("flex min-h-11 w-full items-center justify-between gap-3 rounded-[9px] border px-3 text-left text-[14px]", on ? "border-brand-500 bg-brand-500/10 text-mist-100" : "border-ink-700 text-mist-300 hover:border-ink-600")}>
      <span className="font-medium">{label}</span>
      {sub && <span className="py-1.5 text-right text-[13px] text-mist-400">{sub}</span>}
    </button>
  );
}
