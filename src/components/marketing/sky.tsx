"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import css from "./landing.module.css";

const SkyShader = dynamic(() => import("./sky-shader"), { ssr: false });
const LiquidMetal = dynamic(() => import("@paper-design/shaders-react").then((m) => m.LiquidMetal), { ssr: false });

let verdict: boolean | undefined;

/**
 * Whether this device should run the hero shaders. Phones, reduced motion,
 * data saver and weak machines keep the CSS sky underneath, which is painted
 * first for everybody and is a finished picture on its own.
 */
function capable(): boolean {
  if (verdict !== undefined) return verdict;
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  const blocked =
    window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
    window.matchMedia("(max-width: 767px)").matches ||
    nav.connection?.saveData === true ||
    (nav.hardwareConcurrency ?? 2) < 4 ||
    (nav.deviceMemory ?? 4) < 4;
  if (blocked) return (verdict = false);
  const gl = document.createElement("canvas").getContext("webgl2");
  gl?.getExtension("WEBGL_lose_context")?.loseContext();
  return (verdict = Boolean(gl));
}

/** The shaders are over 1 MB, so nothing asks for them until the page has loaded and gone quiet. */
function useCapable(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let timer = 0;
    const later = () => { timer = window.setTimeout(() => setOn(capable()), 1500); };
    if (document.readyState === "complete") later();
    else window.addEventListener("load", later, { once: true });
    return () => { window.clearTimeout(timer); window.removeEventListener("load", later); };
  }, []);
  return on;
}

/** The dusk sky above the villas, in colours sampled from the render itself. */
export function Sky() {
  const on = useCapable();
  return (
    <div className={css.sky} aria-hidden>
      {on && (
        <div className={css.shader}>
          <SkyShader />
        </div>
      )}
    </div>
  );
}

/**
 * The product mark in liquid metal, or the same mark drawn flat. The SVG clips
 * the shader in CSS; the library's own image mode rasterises the logo through a
 * pipeline that draws nothing under this app's CSP.
 */
export function LiquidMark() {
  const on = useCapable();
  return (
    <span className={css.mark} aria-hidden>
      {on && (
        <LiquidMetal
          shape="none"
          colorBack="#ffffff"
          colorTint="#e8c998"
          repetition={1.5}
          softness={0.35}
          shiftRed={0.2}
          shiftBlue={0.2}
          distortion={0.12}
          contour={0}
          speed={0.6}
          scale={1}
          worldWidth={0}
          worldHeight={0}
          style={{ width: "100%", height: "100%" }}
        />
      )}
    </span>
  );
}
