"use client";

/**
 * The Serenity 267 villa, to walk round and into.
 *
 * Outside is the front page's own model (marketing/scene.ts) with the camera
 * handed to the visitor. Inside are the five rooms of the 360 tour. One button
 * plays the two together as a guided walk; touching anything takes over.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import clsx from "clsx";
import { DoorOpen, Hammer, Home, Loader2, Maximize2, Minimize2, Minus, Moon, Pause, Play, Plus, RotateCw, Sun } from "lucide-react";
import type { FreeView, SceneHandle } from "@/components/marketing/scene";
import { canRun3d } from "@/lib/can-run-3d";
import { OUTSIDE, RENDERED_NOTE, serenityTourForPlot } from "@/lib/showcase/panorama-scenes";
import { PanoramaViewer } from "./panorama-viewer";

const EXITS = [OUTSIDE];
const RAD = Math.PI / 180;
const at = (az: number, el: number, r: number, y = 4.4, x = 0, z = 0): Omit<FreeView, "build"> => ({ az: az * RAD, el: el * RAD, r, x, y, z });

const VIEWS = [
  { key: "corner", label: "Corner", view: at(-38, 8, 30) },
  { key: "front", label: "Front", view: at(0, 3, 28) },
  { key: "right", label: "Right", view: at(88, 7, 30) },
  { key: "rear", label: "Rear", view: at(180, 9, 30) },
  { key: "left", label: "Left", view: at(-88, 7, 30) },
  { key: "roof", label: "Roof", view: at(-30, 56, 31) },
] as const;
const START = VIEWS[0].view;
/** In front of the entrance, looking in. */
const DOOR = at(2, 3, 4.4, 2, 2.2, 1);

/** The guided walk: outside, in at the door, through the rooms, and out to the evening. */
const WALK: Array<{ room?: string; say: string; secs: number }> = [
  { say: "Serenity, a triplex villa on a 267 sq yd plot", secs: 13 },
  { say: "In at the front door", secs: 3.2 },
  { room: "ser-267e-living", say: "Double-height living room", secs: 9 },
  { room: "ser-267e-dining", say: "Dining, open to the living room", secs: 8 },
  { room: "ser-267e-kitchen", say: "Kitchen beside the dining room", secs: 7 },
  { room: "ser-267e-master", say: "Upstairs, the master bedroom", secs: 8 },
  { room: "ser-267e-terrace", say: "The terrace on the second floor", secs: 8 },
  { say: "Home, in the evening", secs: 12 },
];

const turn = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const hold = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export function Villa360({ className }: { className?: string }) {
  const stage = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const handle = useRef<SceneHandle | null>(null);
  /** Where the camera is, where it is going, and how it is being moved. */
  const rig = useRef({ now: { ...START, build: 5 } as FreeView, want: { ...START, build: 5 } as FreeView, spin: true, pace: 2.6, build: 5 });
  const hands = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef(0);

  const [state, setState] = useState<"waiting" | "loading" | "live" | "photo">("waiting");
  const [spin, setSpin] = useState(true);
  const [view, setView] = useState<string | null>("corner");
  const [evening, setEvening] = useState(false);
  const [room, setRoom] = useState<string | null>(null);
  const [step, setStep] = useState<number | null>(null);
  const [full, setFull] = useState(false);

  const scenes = serenityTourForPlot(267, "East")?.scenes ?? [];
  const scene = scenes.find((s) => s.id === room);
  const walking = step !== null;

  /* ------------------------------------------------------- the model */
  useEffect(() => {
    const el = stage.current, box = host.current;
    if (!el || !box) return;
    let gone = false, asked = false;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (still) { rig.current.spin = false; setSpin(false); }

    const start = async () => {
      if (!canRun3d()) { setState("photo"); return; }
      setState("loading");
      try {
        const { createScene } = await import("@/components/marketing/scene");
        if (gone) return;
        const made = await createScene(box, {
          phone: window.matchMedia("(max-width: 820px), (pointer: coarse)").matches, still, day: true,
          free: (dt) => {
            const g = rig.current, n = g.now, w = g.want;
            if (g.spin) w.az += dt * 0.16;
            g.build = Math.min(5, g.build + dt * 0.8); n.build = still ? 5 : g.build;
            const k = still ? 1 : 1 - Math.exp(-dt * g.pace);
            for (const p of ["az", "el", "r", "x", "y", "z"] as const) n[p] += (w[p] - n[p]) * k;
            return n;
          },
        });
        if (gone) { made.dispose(); return; }
        handle.current = made;
        made.setAt(4);
        box.querySelector("canvas")?.addEventListener("webglcontextlost", () => setState("photo"));
        setState("live");
      } catch { if (!gone) setState("photo"); }
    };
    // Nothing is fetched until the visitor is close to it, and nothing is drawn out of sight.
    const near = new IntersectionObserver(([e]) => { if (e?.isIntersecting && !asked) { asked = true; void start(); } }, { rootMargin: "300px" });
    near.observe(el);
    return () => { gone = true; near.disconnect(); handle.current?.dispose(); handle.current = null; };
  }, []);

  useEffect(() => {
    const el = stage.current;
    if (state !== "live" || !el) return;
    const seen = new IntersectionObserver(([e]) => handle.current?.setActive(Boolean(e?.isIntersecting) && !room));
    seen.observe(el);
    return () => seen.disconnect();
  }, [state, room]);

  useEffect(() => {
    const h = handle.current;
    if (state !== "live" || !h) return;
    h.setAt(evening ? 6 : 4); h.setDay(!evening);
  }, [evening, state]);

  const go = useCallback((to: Omit<FreeView, "build">, pace = 2.6) => {
    const g = rig.current;
    g.pace = pace;
    // The short way round.
    g.want = { ...to, az: g.now.az + turn(to.az - g.now.az), build: 5 };
  }, []);
  const setTurning = useCallback((on: boolean) => { rig.current.spin = on; setSpin(on); }, []);

  /* -------------------------------------------------- the guided walk */
  useEffect(() => {
    if (step === null) return;
    const now = WALK[step];
    if (!now) return;
    if (step === 0) { setRoom(null); setEvening(false); setView(null); rig.current.build = 0; Object.assign(rig.current.now, at(-46, 13, 34)); go(at(22, 5, 29), 0.24); setTurning(false); }
    else if (now.room) { setRoom(now.room); setTurning(false); }
    else if (step === 1) { rig.current.build = 5; setTurning(false); go(DOOR, 1.3); }
    else { rig.current.build = 5; setRoom(null); setEvening(true); Object.assign(rig.current.now, at(28, 4, 22)); go(at(4, 4, 29), 0.5); }
    const t = window.setTimeout(() => {
      if (step + 1 < WALK.length) setStep(step + 1);
      else { setStep(null); setTurning(true); }
    }, now.secs * 1000);
    return () => window.clearTimeout(t);
  }, [step, go, setTurning]);

  /** The visitor has taken over: end the walk where it stands. */
  const take = useCallback(() => setStep(null), []);

  const enter = () => {
    take(); setTurning(false); setView(null); go(DOOR, 2.2);
    window.setTimeout(() => setRoom("ser-267e-living"), state === "live" ? 1500 : 0);
  };
  const leave = () => {
    take(); setRoom(null); setView("corner");
    Object.assign(rig.current.now, DOOR); go(START, 1.6);
  };

  /* ------------------------------------------------- hands on the model */
  const nudge = (daz: number, del: number, zoom = 1) => {
    take(); setView(null);
    if (rig.current.spin) setTurning(false);
    const w = rig.current.want;
    rig.current.pace = 9;
    w.az += daz; w.el = hold(w.el + del, -0.03, 1.35); w.r = hold(w.r * zoom, 13, 62);
  };
  const onMove = (e: React.PointerEvent) => {
    const was = hands.current.get(e.pointerId);
    if (!was) return;
    hands.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (hands.current.size > 1) {
      const [a, b] = [...hands.current.values()], d = Math.hypot(a!.x - b!.x, a!.y - b!.y);
      if (pinch.current) nudge(0, 0, pinch.current / d);
      pinch.current = d;
      return;
    }
    const s = 3.4 / (host.current?.clientWidth || 800);
    nudge(-(e.clientX - was.x) * s, (e.clientY - was.y) * s);
  };
  const lift = (e: React.PointerEvent) => { hands.current.delete(e.pointerId); pinch.current = 0; };
  const onKey = (e: React.KeyboardEvent) => {
    const k = { ArrowLeft: [-0.14, 0], ArrowRight: [0.14, 0], ArrowUp: [0, 0.08], ArrowDown: [0, -0.08], "+": [0, 0, 0.88], "=": [0, 0, 0.88], "-": [0, 0, 1.14] }[e.key];
    if (!k) return;
    e.preventDefault(); nudge(k[0]!, k[1]!, k[2]);
  };
  // React's wheel listener cannot stop the page scrolling, so this one is added
  // by hand. It zooms only with ctrl or a pinch, or once the view is full screen.
  const nudgeRef = useRef(nudge);
  nudgeRef.current = nudge;
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey && !document.fullscreenElement) return;
      e.preventDefault(); nudgeRef.current(0, 0, Math.exp(hold(e.deltaY, -60, 60) * 0.004));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);
  useEffect(() => {
    const on = () => setFull(document.fullscreenElement === stage.current);
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);

  /* ---------------------------------------------------------------- */
  // The view is a picture of its own in both themes, so its controls are always light on dark.
  const btn = "inline-flex h-8 items-center justify-center gap-1.5 rounded-full border px-3 text-[12px] font-medium text-white backdrop-blur-md transition-colors";
  const off = "border-white/20 bg-black/45 hover:bg-black/65", on = "border-white/70 bg-black/70";
  const ready = state === "live" || state === "photo";
  const say = walking ? WALK[step]?.say : null;

  return (
    <div>
      <div ref={stage} className={clsx("relative overflow-hidden rounded-2xl border border-ink-700/60 bg-[#0c1526]", className)}>
        <div
          ref={host}
          role="application" tabIndex={room ? -1 : 0}
          aria-label="Interactive 3D villa. Drag or use the arrow keys to go round it, plus and minus to zoom."
          className="absolute inset-0 cursor-grab touch-pan-y outline-none active:cursor-grabbing [&>canvas]:size-full"
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); hands.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); }}
          onPointerMove={onMove} onPointerUp={lift} onPointerCancel={lift} onKeyDown={onKey}
        />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {state === "photo" && <img src="/showcase/serenity/hero-1.webp" alt="The Serenity villa, project render" className="absolute inset-0 size-full object-cover" />}
        {(state === "waiting" || state === "loading") && (
          <div className="absolute inset-0 flex items-center justify-center gap-2 text-[13px] text-white/75" role="status">
            <Loader2 size={14} className="animate-spin" /> Setting out the villa…
          </div>
        )}

        {scene && (
          <div className="absolute inset-0 z-10 animate-[villa-in_.9s_ease-out] motion-reduce:animate-none">
            <PanoramaViewer
              fill scene={scene} scenes={scenes} drift={walking} onTouch={take} watermark={null} controls={false}
              onSceneChange={(id) => { if (id === OUTSIDE) leave(); else { take(); setRoom(id); } }}
              exits={EXITS}
            />
          </div>
        )}

        {ready && (
          <>
            <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-32 bg-gradient-to-t from-black/60 to-transparent" />
            <div className="absolute left-3 top-3 z-20 flex max-w-[70%] flex-wrap items-center gap-1.5">
              <button type="button" onClick={() => { if (walking) take(); else setStep(state === "live" ? 0 : 2); }} className="inline-flex h-9 items-center gap-2 rounded-full bg-white px-4 text-[12.5px] font-semibold text-[#0c1526] shadow-lg transition hover:bg-white/90">
                {walking ? <Pause size={13} /> : <Play size={13} />}{walking ? "Stop here" : "Play the walkthrough"}
              </button>
              <button type="button" onClick={room ? leave : enter} className={clsx(btn, off, "h-9")}>
                {room ? <Home size={13} /> : <DoorOpen size={13} />}{room ? "Back outside" : "Step inside"}
              </button>
            </div>

            <div className="absolute right-3 top-3 z-20 flex flex-col gap-1.5">
              <button type="button" aria-label={full ? "Exit full screen" : "Full screen"} title={full ? "Exit full screen" : "Full screen"} className={clsx(btn, off, "w-8 !px-0")}
                onClick={() => { if (document.fullscreenElement) void document.exitFullscreen(); else void stage.current?.requestFullscreen?.().catch(() => {}); }}>
                {full ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
              </button>
              {!room && state === "live" && (
                <>
                  <button type="button" aria-label="Zoom in" title="Zoom in" onClick={() => nudge(0, 0, 0.8)} className={clsx(btn, off, "w-8 !px-0")}><Plus size={13} /></button>
                  <button type="button" aria-label="Zoom out" title="Zoom out" onClick={() => nudge(0, 0, 1.25)} className={clsx(btn, off, "w-8 !px-0")}><Minus size={13} /></button>
                </>
              )}
            </div>

            {say && (
              <p key={say} aria-live="polite" className="pointer-events-none absolute inset-x-0 bottom-16 z-20 animate-[villa-in_.9s_ease-out] px-4 text-center text-[15px] font-semibold text-white [text-shadow:0_1px_12px_rgb(0_0_0/.8)] motion-reduce:animate-none sm:text-xl">
                {say}
              </p>
            )}
            {walking ? (
              <div className="absolute inset-x-0 bottom-5 z-20 flex justify-center gap-1.5">
                {WALK.map((w, i) => (
                  <button key={w.say} type="button" aria-label={`Go to: ${w.say}`} aria-current={i === step} onClick={() => setStep(i)} className="grid h-6 place-items-center px-0.5">
                    <span className={clsx("block h-1 rounded-full transition-all", i === step ? "w-9 bg-white" : i < step ? "w-5 bg-white/70" : "w-5 bg-white/35")} />
                  </button>
                ))}
              </div>
            ) : (
              <div className="absolute inset-x-3 bottom-3 z-20 flex justify-start gap-1.5 overflow-x-auto [scrollbar-width:none] sm:flex-wrap sm:justify-center [&>button]:shrink-0">
                {room ? scenes.map((s) => (
                  <button key={s.id} type="button" aria-pressed={s.id === room} onClick={() => setRoom(s.id)} className={clsx(btn, s.id === room ? on : off)}>{s.title}</button>
                )) : state === "live" && (
                  <>
                    <button type="button" aria-pressed={spin} onClick={() => setTurning(!spin)} className={clsx(btn, spin ? on : off)}><RotateCw size={12} /> Turn</button>
                    {VIEWS.map((v) => (
                      <button key={v.key} type="button" aria-pressed={view === v.key && !spin} className={clsx(btn, view === v.key && !spin ? on : off)}
                        onClick={() => { setTurning(false); setView(v.key); go(v.view); }}>{v.label}</button>
                    ))}
                    <button type="button" aria-pressed={evening} onClick={() => setEvening(!evening)} className={clsx(btn, off)}>{evening ? <Sun size={12} /> : <Moon size={12} />}{evening ? "Daylight" : "Evening"}</button>
                    <button type="button" onClick={() => { rig.current.build = 0; }} className={clsx(btn, off)}><Hammer size={12} /> Watch it build</button>
                  </>
                )}
              </div>
            )}
          </>
        )}
      </div>
      <p className="mt-2 text-[11px] text-mist-500">
        {scene ? `${scene.plan}. ${RENDERED_NOTE}` : "3D model of the 267 sq yd east-facing villa, drawn from the project elevations. Planting and neighbouring plots are indicative."}
      </p>
    </div>
  );
}
