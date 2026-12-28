"use client";

import { Moon, Sun } from "lucide-react";
import { applyTheme } from "@/lib/theme";

/**
 * One press, light or dark. It keeps no state of its own: the icon is chosen by
 * the stylesheet, so it is right in the first paint and can never disagree with
 * the page. "Follow my device" stays in quick settings, which hears about a
 * press here through the event applyTheme sends.
 */
export function ThemeSwitch({ className }: { className?: string }) {
  function flip() {
    const now = document.documentElement.dataset.theme
      ?? (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
    applyTheme(now === "dark" ? "light" : "dark");
  }
  return (
    <button type="button" onClick={flip} className={className} title="Light or dark">
      <Sun size={18} strokeWidth={1.9} className="hidden dark:block" aria-hidden />
      <Moon size={18} strokeWidth={1.9} className="block dark:hidden" aria-hidden />
      <span className="sr-only">
        <span className="hidden dark:inline">Switch to light</span>
        <span className="dark:hidden">Switch to dark</span>
      </span>
    </button>
  );
}
