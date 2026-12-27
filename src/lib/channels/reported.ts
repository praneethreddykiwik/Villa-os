import type { Connection, Post } from "../types";

/** A number the platform reported, or null. Never a stand-in: a made-up figure looks exactly like a real one. */
export function reported(source: unknown, ...keys: string[]): number | null {
  for (const key of keys) {
    const v = (source as Record<string, unknown> | null | undefined)?.[key];
    if (typeof v === "number" && Number.isFinite(v)) return v;
  }
  return null;
}

/** The account someone has connected for this business, or undefined after they disconnect it. */
export function connectedAccount(connections: Connection[], brandId: string, channel: Connection["channel"]): Connection | undefined {
  return connections.find((c) => c.brandId === brandId && c.channel === channel && c.status !== "disconnected");
}

/** What this business really published on a channel, newest first. */
export function publishedOn(posts: Post[], brandId: string, channel: Connection["channel"]) {
  return posts
    .filter((p) => p.brandId === brandId)
    .flatMap((post) => post.targets.filter((t) => t.channel === channel && t.externalId && t.status === "published").map((target) => ({ post, target })))
    .sort((a, b) => (b.post.publishedAt ?? "").localeCompare(a.post.publishedAt ?? ""));
}

/** One day of reach, as the platform gives it. */
export function daily(series: unknown): { date: string; value: number }[] {
  return Array.isArray(series)
    ? series.filter((p): p is { date: string; value: number } => typeof p?.date === "string" && Number.isFinite(p?.value))
    : [];
}
