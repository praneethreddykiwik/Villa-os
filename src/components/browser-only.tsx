"use client";

import dynamic from "next/dynamic";

/**
 * Screens built around dates. The live server runs on UTC, so drawing them
 * there would first show every time five and a half hours early.
 */
const Loading = () => <div aria-hidden className="h-[480px] animate-pulse rounded-[14px] bg-ink-800" />;

export const Composer = dynamic(() => import("./composer").then((m) => m.Composer), { ssr: false, loading: Loading });
export const CalendarView = dynamic(() => import("./calendar-view").then((m) => m.CalendarView), { ssr: false, loading: Loading });
