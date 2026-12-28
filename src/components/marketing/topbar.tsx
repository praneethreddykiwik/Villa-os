"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { ThemeSwitch } from "@/components/theme-switch";
import { PRODUCT_NAME } from "@/lib/product";
import css from "./landing.module.css";

/**
 * The header, and the one listener that starts each part of the page as it is
 * reached. The ring round the logo closes over the length of the page: a full
 * turn, 360 degrees, from the first line to the last.
 */
export function Topbar({ walkthrough, parts }: { walkthrough: string; parts: Array<{ id: string; name: string }> }) {
  const bar = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = bar.current, page = el?.parentElement;
    if (!el || !page) return;
    const light = [...page.querySelectorAll<HTMLElement>("[data-light]")];
    let frame = 0;
    const run = () => {
      frame = 0;
      const total = document.documentElement.scrollHeight - window.innerHeight;
      el.style.setProperty("--turn", String(total > 0 ? Math.min(1, window.scrollY / total) : 0));
      el.toggleAttribute("data-on-light", light.some((s) => { const r = s.getBoundingClientRect(); return r.top <= 36 && r.bottom > 36; }));
      el.toggleAttribute("data-moved", window.scrollY > window.innerHeight * 0.6);
    };
    const ask = () => { frame ||= requestAnimationFrame(run); };
    run();
    window.addEventListener("scroll", ask, { passive: true });
    window.addEventListener("resize", ask);

    // Hidden-until-reached only begins once this has run, so a page without
    // scripts shows everything.
    page.dataset.motion = "on";
    const io = new IntersectionObserver((es) => {
      for (const e of es) if (e.isIntersecting) { (e.target as HTMLElement).dataset.on = ""; io.unobserve(e.target); }
    }, { threshold: 0.25, rootMargin: "0px 0px -8% 0px" });
    page.querySelectorAll("[data-reveal]").forEach((n) => io.observe(n));
    return () => { cancelAnimationFrame(frame); io.disconnect(); window.removeEventListener("scroll", ask); window.removeEventListener("resize", ask); };
  }, []);

  return (
    <header ref={bar} className={css.bar}>
      <span className={css.brand}>
        <svg viewBox="0 0 64 64" aria-hidden fill="none" stroke="currentColor" strokeWidth={5} strokeLinecap="round" strokeLinejoin="round">
          <circle cx="32" cy="32" r="26" className={css.ring} />
          <circle cx="32" cy="32" r="26" pathLength={1} className={css.turn} transform="rotate(-90 32 32)" />
          <path d="M19 32L32 21L45 32M24 32V44H40V32" />
        </svg>
        <b>{PRODUCT_NAME}</b>
      </span>
      <nav aria-label="Main">
        <span className={css.parts}>{parts.map((p) => <a key={p.id} href={`#${p.id}`}>{p.name}</a>)}</span>
        <a href={walkthrough} className={css.barCta}>Book a walkthrough</a>
        <ThemeSwitch className={css.theme} />
        <Link href="/signin" className={css.signin}>Sign in</Link>
      </nav>
    </header>
  );
}
