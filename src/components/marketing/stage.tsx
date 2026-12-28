"use client";

import { useEffect, useRef, useState } from "react";
import css from "./landing.module.css";
import { THEME_EVENT } from "@/lib/theme";
import type { SceneHandle } from "./scene";

/**
 * The 3D villa behind the first half of the page. The words are ordinary page
 * content that scrolls over it, so they read, search and print without it.
 *
 * Nothing is asked for until the page has loaded. Data saver, weak machines
 * and browsers without WebGL 2 get a photograph instead.
 */
function capable(): boolean {
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  if (nav.connection?.saveData || (nav.hardwareConcurrency ?? 4) < 4 || (nav.deviceMemory ?? 4) < 3) return false;
  const gl = document.createElement("canvas").getContext("webgl2");
  gl?.getExtension("WEBGL_lose_context")?.loseContext();
  return Boolean(gl);
}

/** Day or night, by the same rule the stylesheet uses. */
function isDay(): boolean {
  const chosen = document.documentElement.dataset.theme;
  return chosen ? chosen === "light" : window.matchMedia("(prefers-color-scheme: light)").matches;
}

export function Stage({ children }: { children: React.ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"waiting" | "live" | "photo">("waiting");

  useEffect(() => {
    const el = root.current, box = host.current;
    if (!el || !box) return;
    let scene: SceneHandle | null = null, gone = false, timer = 0, frame = 0;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const beats = [...el.querySelectorAll<HTMLElement>("[data-beat]")];

    /** Where the middle of the window falls between the middles of two moments. */
    const measure = () => {
      frame = 0;
      if (!scene) return;
      const mid = window.innerHeight / 2;
      const at = beats.map((b) => { const r = b.getBoundingClientRect(); return r.top + r.height / 2 - mid; });
      let i = 0;
      while (i < at.length - 1 && at[i + 1]! <= 0) i++;
      const next = at[i + 1];
      const f = next === undefined || at[i]! > 0 ? 0 : -at[i]! / (next - at[i]!);
      // Rest while a moment is being read; move in the space between two.
      const t = Math.min(1, Math.max(0, (f - 0.14) / 0.72));
      // Each part names the moment of the villa it wants, so some are skipped over.
      const from = Number(beats[i]!.dataset.beat), to = Number(beats[Math.min(i + 1, beats.length - 1)]!.dataset.beat);
      scene.setAt(from + (to - from) * (still ? Math.round(f) : t));
    };
    const onScroll = () => { frame ||= requestAnimationFrame(measure); };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === "mouse") scene?.setPointer((e.clientX / window.innerWidth) * 2 - 1, (e.clientY / window.innerHeight) * 2 - 1);
    };
    const device = window.matchMedia("(prefers-color-scheme: light)");
    const onTheme = () => scene?.setDay(isDay());
    window.addEventListener(THEME_EVENT, onTheme); device.addEventListener("change", onTheme);
    const seen = new IntersectionObserver(([e]) => scene?.setActive(e?.isIntersecting ?? true));

    const start = () => {
      timer = window.setTimeout(async () => {
        if (!capable()) { setState("photo"); return; }
        try {
          const { createScene } = await import("./scene");
          if (gone) return;
          const made = await createScene(box, { phone: window.matchMedia("(max-width: 820px), (pointer: coarse)").matches, still, day: isDay() });
          if (gone) { made.dispose(); return; }
          scene = made;
          made.setDay(isDay()); measure(); seen.observe(el);
          box.querySelector("canvas")?.addEventListener("webglcontextlost", () => setState("photo"));
          setState("live");
        } catch { if (!gone) setState("photo"); }
      }, 60);
    };
    if (document.readyState === "complete") start();
    else window.addEventListener("load", start, { once: true });
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    if (!still) window.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      gone = true; window.clearTimeout(timer); cancelAnimationFrame(frame); seen.disconnect(); scene?.dispose();
      window.removeEventListener(THEME_EVENT, onTheme); device.removeEventListener("change", onTheme);
      window.removeEventListener("load", start); window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll); window.removeEventListener("pointermove", onMove);
    };
  }, []);

  return (
    <div ref={root} className={css.stage} data-state={state}>
      <div className={css.view} aria-hidden>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {state === "photo" && <img src="/showcase/serenity/hero-1.webp" alt="" />}
        <div ref={host} className={css.canvas} />
        <div className={css.scrim} />
      </div>
      <div className={css.flow}>{children}</div>
    </div>
  );
}
