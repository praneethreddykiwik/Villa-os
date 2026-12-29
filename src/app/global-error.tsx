"use client";

import { useEffect } from "react";
import { reloadIfStale } from "@/lib/stale-version";
import { readThemeChoice, THEME_COOKIE } from "@/lib/theme";
import "./globals.css";

function savedTheme(): string | undefined {
  if (typeof document === "undefined") return "light";
  const raw = document.cookie.split("; ").find((c) => c.startsWith(`${THEME_COOKIE}=`))?.slice(THEME_COOKIE.length + 1);
  const choice = readThemeChoice(raw);
  return choice === "system" ? undefined : choice;
}

/**
 * The last safety net, for failures outside the app shell's own boundary: the
 * sign-in screen, the front page and the shell itself. Without it the browser
 * shows a bare "Application error" with no way forward.
 */
export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => {
    if (!reloadIfStale(error)) console.error("[root] render error", error);
  }, [error]);

  return (
    <html lang="en" data-theme={savedTheme()} suppressHydrationWarning>
      <body className="min-h-screen bg-ink-950">
        <div className="grid min-h-screen place-items-center px-6">
          <div className="max-w-sm text-center" role="alert">
            <h1 className="text-[22px] font-semibold tracking-tight text-mist-100">This page needs a refresh</h1>
            <p className="mt-2 text-[14px] leading-relaxed text-mist-400">
              It could not finish loading, and refreshing usually fixes that. If it happens again, tell your administrator what you had just pressed.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-6 inline-flex rounded-lg bg-brand-500 px-4 py-2 text-[14px] font-medium text-[var(--a-on)] hover:bg-brand-600"
            >
              Refresh the page
            </button>
          </div>
        </div>
      </body>
    </html>
  );
}
