"use client";

import { useEffect, useMemo, useState } from "react";
import { Film, Loader2, Plus, Scissors, Sparkles, Trash2, Type } from "lucide-react";
import clsx from "clsx";
import type { Brand, MediaAsset, MediaEdit, MediaOverlay, PostFormat } from "@/lib/types";
import { Badge, Card, SectionTitle } from "./ui";
import { MediaUpload } from "./media-upload";

/**
 * VIDEO STUDIO
 *
 * A declarative editor: every control writes into a `MediaEdit` recipe, and the
 * server turns that recipe into an ffmpeg filtergraph. Nothing is destructive —
 * the master file is never touched, and each aspect ratio is a separate cached
 * render, because a 9:16 reel and a 4:5 feed post genuinely need different crops.
 */

const ASPECT_BOX: Record<string, { w: number; h: number }> = {
  "9:16": { w: 9, h: 16 },
  "4:5": { w: 4, h: 5 },
  "1:1": { w: 1, h: 1 },
  "16:9": { w: 16, h: 9 },
};

const TARGETS: Array<{ format: PostFormat; label: string; aspect: string }> = [
  { format: "reel", label: "Reel / TikTok / Short", aspect: "9:16" },
  { format: "story", label: "Story", aspect: "9:16" },
  { format: "feed", label: "Feed post", aspect: "4:5" },
  { format: "carousel", label: "Carousel", aspect: "1:1" },
];

export function Studio({
  brand,
  media,
  defaultEdit,
  canUpload = false,
}: {
  brand: Brand;
  media: MediaAsset[];
  defaultEdit: MediaEdit;
  /** `marketing.publish`, resolved on the server — the upload route enforces it. */
  canUpload?: boolean;
}) {
  const [assetId, setAssetId] = useState(media[0]?.id ?? "");
  const asset = media.find((m) => m.id === assetId);
  const [edit, setEdit] = useState<MediaEdit>(asset?.edit ?? defaultEdit);
  const [formats, setFormats] = useState<PostFormat[]>(["reel"]);
  const [busy, setBusy] = useState(false);
  const [renders, setRenders] = useState<Array<{ aspect: string; outputPath: string; simulated: boolean; command: string; ok: boolean }>>([]);
  const [hooks, setHooks] = useState<string[]>([]);
  const [hooksBusy, setHooksBusy] = useState(false);

  // The library starts empty, so the first upload arrives through
  // `router.refresh()` after the picker has already defaulted to "". Without
  // this, the clip lands in the grid but nothing is selected and every control
  // still edits nothing.
  useEffect(() => {
    if (!asset && media.length > 0) {
      setAssetId(media[0].id);
      setEdit(media[0].edit ?? defaultEdit);
    }
  }, [asset, media, defaultEdit]);

  const duration = asset?.durationSec ?? 30;
  const set = <K extends keyof MediaEdit>(k: K, v: MediaEdit[K]) => setEdit((e) => ({ ...e, [k]: v }));

  const aspects = useMemo(() => [...new Set(formats.map((f) => TARGETS.find((t) => t.format === f)?.aspect ?? "9:16"))], [formats]);

  async function render() {
    if (!asset) return;
    setBusy(true);
    try {
      const res = await fetch("/api/render", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ assetId: asset.id, edit, formats }),
      });
      const json = await res.json();
      setRenders(json.results ?? []);
    } finally {
      setBusy(false);
    }
  }

  async function suggestHooks() {
    // The generator rewrites an *existing* opening line — it is given the current
    // hook as the one that is underperforming. With no overlay written yet there
    // is nothing to rewrite, and feeding it a made-up line would return five
    // replacements for words the user never wrote. Stay disabled instead.
    const currentHook = edit.overlays[0]?.text?.trim();
    if (!currentHook) return;
    setHooksBusy(true);
    try {
      const res = await fetch("/api/ai/copy", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          brandId: brand.id,
          topic: asset?.tags.join(" ") ?? "this video",
          format: "reel",
          channels: ["instagram"],
          hooksFor: currentHook,
        }),
      });
      const json = await res.json();
      setHooks(json.hooks ?? []);
    } finally {
      setHooksBusy(false);
    }
  }

  function addOverlay(text: string) {
    const o: MediaOverlay = {
      id: `ov_${Math.random().toString(36).slice(2, 8)}`,
      type: "text",
      text,
      x: 0.5,
      y: 0.18,
      startSec: 0,
      endSec: Math.min(3, edit.trimEndSec),
      size: 54,
      color: "white",
    };
    set("overlays", [...edit.overlays, o]);
  }

  const box = ASPECT_BOX[aspects[0] ?? "9:16"];

  return (
    <div className="grid gap-5 xl:grid-cols-[300px_1fr_320px]">
      {/* ---- Asset picker --------------------------------------------------- */}
      <Card className="h-fit">
        <SectionTitle title="Clips" hint={media.length ? `${media.length} in the library` : "Nothing in the library yet"} />
        <div className="mb-3">
          <MediaUpload canUpload={canUpload} />
        </div>
        {media.length === 0 && (
          <p className="mb-3 rounded-lg border border-dashed border-ink-600 p-3 text-[12px] leading-relaxed text-mist-400">
            Upload a clip to start editing. Everything below — trim, framing, captions and the render targets — works on
            the selected clip, so there is nothing to preview until one is here.
          </p>
        )}
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 xl:grid-cols-3">
          {media.map((m) => (
            <button
              key={m.id}
              onClick={() => {
                setAssetId(m.id);
                setEdit(m.edit ?? defaultEdit);
                setRenders([]);
              }}
              className={clsx("relative aspect-[9/16] overflow-hidden rounded-lg border-2", m.id === assetId ? "border-brand-500" : "border-ink-700 hover:border-ink-600")}
              style={{ background: `linear-gradient(150deg, ${brand.color}55, #10141f)` }}
            >
              <span className="absolute left-1 top-1 rounded bg-black/50 px-1 text-[11px] text-white">{m.durationSec}s</span>
              <span className="absolute inset-x-1 bottom-1 truncate text-left text-[11px] text-mist-200">{m.tags[0]}</span>
            </button>
          ))}
        </div>
      </Card>

      {/* ---- Preview + timeline --------------------------------------------- */}
      <div className="space-y-5">
        <Card>
          <SectionTitle
            title="Preview"
            hint={`Cropping to ${aspects.join(", ")} around the focal point`}
            action={<Badge tone="brand">{edit.trimEndSec - edit.trimStartSec}s</Badge>}
          />
          <div className="flex justify-center">
            <div
              className="relative overflow-hidden rounded-xl border border-ink-700"
              style={{
                width: 260,
                height: (260 * box.h) / box.w,
                background: `linear-gradient(${160 + edit.focalX * 40}deg, ${brand.color}66, #0b0e16)`,
                filter: `brightness(${1 + edit.brightness}) saturate(${edit.saturation})`,
              }}
            >
              {/* Focal-point marker: this is what the crop centres on. */}
              <span
                className="absolute h-8 w-8 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white/70"
                style={{ left: `${edit.focalX * 100}%`, top: `${edit.focalY * 100}%` }}
              />
              {/* An overlay with no text yet draws nothing, matching the render:
                  ffmpeg is handed the same empty list, so the preview does not
                  show a box the exported video will not have. */}
              {edit.overlays.filter((o) => o.text?.trim()).map((o) => (
                <span
                  key={o.id}
                  className="absolute -translate-x-1/2 -translate-y-1/2 rounded bg-black/40 px-2 py-0.5 text-center font-bold leading-tight"
                  style={{ left: `${o.x * 100}%`, top: `${o.y * 100}%`, color: o.color, fontSize: o.size / 4.2 }}
                >
                  {o.text}
                </span>
              ))}
              {edit.captionsEnabled && (
                <span
                  className={clsx(
                    "absolute inset-x-3 rounded bg-black/70 px-1 py-0.5 text-center text-[12px] font-semibold text-white",
                    edit.captionStyle === "bold-center" ? "top-1/2" : "bottom-6",
                  )}
                >
                  burned-in captions
                </span>
              )}
            </div>
          </div>

          {/* Trim timeline */}
          <div className="mt-5">
            <div className="mb-1.5 flex items-center gap-2 text-[12px] text-mist-400">
              <Scissors size={12} /> Trim
              <span className="tnum ml-auto text-mist-200">
                {edit.trimStartSec.toFixed(1)}s → {edit.trimEndSec.toFixed(1)}s
              </span>
            </div>
            <div className="relative h-9 overflow-hidden rounded-lg bg-ink-800">
              <div
                className="absolute inset-y-0 bg-brand-500/25 border-x-2 border-brand-500"
                style={{
                  left: `${(edit.trimStartSec / duration) * 100}%`,
                  right: `${100 - (edit.trimEndSec / duration) * 100}%`,
                }}
              />
              {Array.from({ length: 24 }).map((_, i) => (
                <span key={i} className="absolute top-0 h-full w-px bg-ink-700" style={{ left: `${(i / 24) * 100}%` }} />
              ))}
            </div>
            <div className="mt-2 grid grid-cols-2 gap-3">
              <label className="text-[12px] text-mist-400">
                Start
                <input type="range" min={0} max={duration} step={0.5} value={edit.trimStartSec}
                  onChange={(e) => set("trimStartSec", Math.min(Number(e.target.value), edit.trimEndSec - 1))}
                  className="mt-1 w-full accent-[var(--color-brand-500)]" />
              </label>
              <label className="text-[12px] text-mist-400">
                End
                <input type="range" min={1} max={duration} step={0.5} value={edit.trimEndSec}
                  onChange={(e) => set("trimEndSec", Math.max(Number(e.target.value), edit.trimStartSec + 1))}
                  className="mt-1 w-full accent-[var(--color-brand-500)]" />
              </label>
            </div>
          </div>
        </Card>

        <Card>
          <SectionTitle title="Render targets" hint="One file for each shape" />
          <div className="flex flex-wrap gap-2">
            {TARGETS.map((t) => {
              const on = formats.includes(t.format);
              return (
                <button
                  key={t.format}
                  onClick={() => setFormats((f) => (on ? f.filter((x) => x !== t.format) : [...f, t.format]))}
                  className={clsx("rounded-lg border px-2.5 py-1.5 text-[13px]", on ? "border-brand-500 bg-brand-500/12 text-mist-100" : "border-ink-700 text-mist-300 hover:border-ink-600")}
                >
                  {t.label} <span className="text-mist-400">· {t.aspect}</span>
                </button>
              );
            })}
          </div>

          <button
            onClick={render}
            disabled={busy || !formats.length}
            className="mt-3 flex items-center gap-2 rounded-lg bg-brand-500 px-3.5 py-2 text-[14px] font-medium text-[var(--a-on)] hover:bg-brand-600 disabled:opacity-40"
          >
            {busy ? <Loader2 size={14} className="animate-spin" /> : <Film size={14} />}
            Render {aspects.length} version{aspects.length === 1 ? "" : "s"}
          </button>

          {renders.length > 0 && (
            <div className="mt-3 space-y-2">
              {renders.map((r) => (
                <div key={r.aspect} className="rounded-lg border border-ink-700 p-2.5">
                  <div className="flex items-center gap-2">
                    <Badge tone={r.ok ? "good" : "bad"}>{r.aspect}</Badge>
                    <span className="truncate text-[13px] text-mist-200">{r.outputPath}</span>
                    {r.simulated && <Badge tone="warn">Not exported: unavailable on this server</Badge>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* ---- Controls -------------------------------------------------------- */}
      <div className="space-y-5">
        <Card>
          <SectionTitle title="Framing" hint="Where the crop centres when changing aspect" />
          <div className="space-y-3 text-[12px] text-mist-400">
            <label className="block">
              Focal X <span className="tnum float-right text-mist-200">{edit.focalX.toFixed(2)}</span>
              <input type="range" min={0} max={1} step={0.01} value={edit.focalX} onChange={(e) => set("focalX", Number(e.target.value))} className="mt-1 w-full accent-[var(--color-brand-500)]" />
            </label>
            <label className="block">
              Focal Y <span className="tnum float-right text-mist-200">{edit.focalY.toFixed(2)}</span>
              <input type="range" min={0} max={1} step={0.01} value={edit.focalY} onChange={(e) => set("focalY", Number(e.target.value))} className="mt-1 w-full accent-[var(--color-brand-500)]" />
            </label>
            <label className="block">
              Speed <span className="tnum float-right text-mist-200">{edit.speed.toFixed(2)}x</span>
              <input type="range" min={0.5} max={2} step={0.05} value={edit.speed} onChange={(e) => set("speed", Number(e.target.value))} className="mt-1 w-full accent-[var(--color-brand-500)]" />
            </label>
            <label className="block">
              Brightness <span className="tnum float-right text-mist-200">{edit.brightness.toFixed(2)}</span>
              <input type="range" min={-0.3} max={0.3} step={0.01} value={edit.brightness} onChange={(e) => set("brightness", Number(e.target.value))} className="mt-1 w-full accent-[var(--color-brand-500)]" />
            </label>
            <label className="block">
              Saturation <span className="tnum float-right text-mist-200">{edit.saturation.toFixed(2)}</span>
              <input type="range" min={0} max={2} step={0.02} value={edit.saturation} onChange={(e) => set("saturation", Number(e.target.value))} className="mt-1 w-full accent-[var(--color-brand-500)]" />
            </label>
            <label className="block">
              Music volume <span className="tnum float-right text-mist-200">{edit.musicVolume.toFixed(2)}</span>
              <input type="range" min={0} max={1} step={0.05} value={edit.musicVolume} onChange={(e) => set("musicVolume", Number(e.target.value))} className="mt-1 w-full accent-[var(--color-brand-500)]" />
            </label>
          </div>
        </Card>

        <Card>
          <SectionTitle title="Captions" hint="Burned in — most feeds autoplay muted" />
          <label className="flex items-center gap-2 text-[13px] text-mist-200">
            <input type="checkbox" checked={edit.captionsEnabled} onChange={(e) => set("captionsEnabled", e.target.checked)} className="accent-[var(--color-brand-500)]" />
            Burn captions into the video
          </label>
          {edit.captionsEnabled && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {(["bold-center", "karaoke", "subtle-bottom"] as const).map((s) => (
                <button
                  key={s}
                  onClick={() => set("captionStyle", s)}
                  className={clsx("rounded-lg border px-2 py-1 text-[12px]", edit.captionStyle === s ? "border-brand-500 bg-brand-500/12" : "border-ink-700 text-mist-300")}
                >
                  {s.replace("-", " ")}
                </button>
              ))}
            </div>
          )}
        </Card>

        <Card>
          <SectionTitle
            title="Hook overlay"
            hint="The first 3 seconds decide the reach"
            action={
              <button
                onClick={suggestHooks}
                disabled={hooksBusy || !edit.overlays[0]?.text?.trim()}
                title={edit.overlays[0]?.text?.trim() ? "Rewrite the current hook" : "Write a hook in the text overlay first — hooks are rewritten from the line you have"}
                className="flex items-center gap-1 rounded-lg border border-ink-700 px-2 py-1 text-[12px] text-mist-200 hover:border-ink-600 disabled:opacity-40"
              >
                {hooksBusy ? <Loader2 size={11} className="animate-spin" /> : <Sparkles size={11} />} AI hooks
              </button>
            }
          />
          {hooks.length > 0 && (
            <div className="mb-3 space-y-1">
              {hooks.map((h) => (
                <button key={h} onClick={() => addOverlay(h)} className="flex w-full items-center gap-1.5 rounded-lg border border-ink-700 px-2 py-1.5 text-left text-[13px] text-mist-200 hover:border-brand-500">
                  <Plus size={11} className="shrink-0 text-brand-400" /> {h}
                </button>
              ))}
            </div>
          )}
          <div className="space-y-2">
            {edit.overlays.map((o) => (
              <div key={o.id} className="rounded-lg border border-ink-700 p-2">
                <div className="flex items-center gap-1.5">
                  <Type size={11} className="text-mist-400" />
                  <input
                    value={o.text ?? ""}
                    onChange={(e) => set("overlays", edit.overlays.map((x) => (x.id === o.id ? { ...x, text: e.target.value } : x)))}
                    placeholder="Type the overlay text…"
                    className="min-w-0 flex-1 bg-transparent text-[13px] text-mist-100 outline-none placeholder:text-mist-500"
                  />
                  <button onClick={() => set("overlays", edit.overlays.filter((x) => x.id !== o.id))} className="text-mist-400 hover:text-bad-400">
                    <Trash2 size={11} />
                  </button>
                </div>
                <div className="mt-1.5 grid grid-cols-2 gap-2 text-[12px] text-mist-400">
                  <label>x<input type="range" min={0} max={1} step={0.01} value={o.x} onChange={(e) => set("overlays", edit.overlays.map((x) => (x.id === o.id ? { ...x, x: Number(e.target.value) } : x)))} className="w-full accent-[var(--color-brand-500)]" /></label>
                  <label>y<input type="range" min={0} max={1} step={0.01} value={o.y} onChange={(e) => set("overlays", edit.overlays.map((x) => (x.id === o.id ? { ...x, y: Number(e.target.value) } : x)))} className="w-full accent-[var(--color-brand-500)]" /></label>
                </div>
              </div>
            ))}
            {/* Starts empty. A placeholder string here is not a prompt — it is
                the overlay's real text, and "Your hook here" burns into the
                rendered video for anyone who does not notice the field. */}
            <button onClick={() => addOverlay("")} className="flex w-full items-center justify-center gap-1 rounded-lg border border-dashed border-ink-600 py-1.5 text-[13px] text-mist-400 hover:border-ink-500 hover:text-mist-200">
              <Plus size={12} /> Add text overlay
            </button>
          </div>
        </Card>
      </div>
    </div>
  );
}
