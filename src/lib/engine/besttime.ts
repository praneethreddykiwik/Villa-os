import type { ChannelId, Database } from "../types";
import { mean } from "../metrics/stats";

/**
 * BEST-TIME-TO-POST ENGINE
 *
 * Generic "best time to post" charts you find online are worthless because they
 * average across every industry and timezone. This engine only ever looks at one
 * account's own history, and it is explicit about the two failure modes:
 *
 *  - Thin data. A cell with one post is noise. We shrink every cell towards the
 *    account mean using a James–Stein style estimator, weighted by sample count,
 *    so a 1-post cell barely moves off the average and a 12-post cell is trusted.
 *
 *  - Self-fulfilling bias. If you only ever post at 09:00, 09:00 looks best
 *    because it is all you have. We surface `coverage` per cell so the UI can
 *    show which recommendations are backed by evidence and which are extrapolated.
 */

export interface HeatCell {
  day: number; // 0 = Sunday
  hour: number;
  /** Shrunk engagement-rate estimate for the cell. */
  score: number;
  /** Raw average before shrinkage. */
  raw: number;
  samples: number;
  /** 0..1 — how much of the score is evidence vs. the prior. */
  confidence: number;
}

const PRIOR_STRENGTH = 4; // posts needed before a cell is trusted over the mean

/** Building a formatter costs far more than using one, and a page asks hundreds of times. */
const clocks = new Map<string, Intl.DateTimeFormat>();
function clockFor(zone: string): Intl.DateTimeFormat {
  let f = clocks.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" });
    clocks.set(zone, f);
  }
  return f;
}

/** Day and hour on the brand's own clock. The live server runs on UTC. */
function localClock(ms: number, timezone: string | undefined): Date {
  // A Date whose UTC fields read as local time in that zone.
  try {
    const p = Object.fromEntries(
      clockFor(timezone || "Asia/Kolkata")
        .formatToParts(new Date(ms)).map((x) => [x.type, Number(x.value)]),
    );
    return new Date(Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second));
  } catch {
    return new Date(ms);
  }
}
const zoneOf = (db: Database, brandId: string) => db.brands.find((b) => b.id === brandId)?.timezone;

export const DEFAULT_POSTING_TIMES = ["11:00", "18:00"];

/**
 * The next free posting time. Unlike the advice below this needs no history:
 * it is the brand's own fixed times, skipping any that already hold a post.
 */
export function nextOpenSlot(db: Database, brandId: string, from = new Date()): string {
  const brand = db.brands.find((b) => b.id === brandId);
  const times = brand?.postingTimes?.length ? brand.postingTimes : DEFAULT_POSTING_TIMES;
  const taken = db.posts
    .filter((p) => p.brandId === brandId && p.scheduledAt && ["scheduled", "approved", "needs_approval"].includes(p.status))
    .map((p) => Date.parse(p.scheduledAt!));
  const clock = localClock(from.getTime(), brand?.timezone);
  const shift = clock.getTime() - Math.floor(from.getTime() / 1000) * 1000;
  for (let day = 0; day < 180; day++) {
    for (const t of [...times].sort()) {
      const [h, m] = t.split(":").map(Number);
      const at = Date.UTC(clock.getUTCFullYear(), clock.getUTCMonth(), clock.getUTCDate() + day, h, m) - shift;
      // Ten minutes' notice, so a slot is never already gone when it is chosen.
      if (at < from.getTime() + 600_000 || taken.some((x) => Math.abs(x - at) < 1_800_000)) continue;
      return new Date(at).toISOString();
    }
  }
  return new Date(from.getTime() + 86_400_000).toISOString();
}

export function buildHeatmap(db: Database, brandId: string, channel?: ChannelId): HeatCell[] {
  const posts = db.posts.filter(
    (p) =>
      p.brandId === brandId &&
      p.status === "published" &&
      p.metrics &&
      p.publishedAt &&
      (!channel || p.targets.some((t) => t.channel === channel)),
  );

  // No published post with metrics means there is no account mean to shrink
  // towards and no evidence in any cell. An empty grid is the honest answer:
  // filling 168 cells from a placeholder prior would paint a confident-looking
  // heatmap out of nothing, which is exactly the failure this engine exists to
  // avoid. Callers treat an empty result as "no signal yet".
  if (!posts.length) return [];

  const zone = zoneOf(db, brandId);
  const buckets = new Map<string, number[]>();
  for (const p of posts) {
    const d = localClock(Date.parse(p.publishedAt!), zone);
    const key = `${d.getUTCDay()}-${d.getUTCHours()}`;
    buckets.set(key, [...(buckets.get(key) ?? []), p.metrics!.engagementRate]);
  }
  const globalMean = mean(posts.map((p) => p.metrics!.engagementRate));

  const cells: HeatCell[] = [];
  for (let day = 0; day < 7; day++) {
    for (let hour = 0; hour < 24; hour++) {
      const vals = buckets.get(`${day}-${hour}`) ?? [];
      const raw = vals.length ? mean(vals) : globalMean;
      const n = vals.length;
      // Shrinkage: score = (n*raw + k*prior) / (n + k)
      const score = (n * raw + PRIOR_STRENGTH * globalMean) / (n + PRIOR_STRENGTH);
      cells.push({
        day,
        hour,
        raw,
        score,
        samples: n,
        confidence: n / (n + PRIOR_STRENGTH),
      });
    }
  }
  return cells;
}

export interface SlotSuggestion {
  isoTime: string;
  day: number;
  hour: number;
  score: number;
  confidence: number;
  reason: string;
}

/**
 * Propose the next N publishing slots.
 *
 * Constraints applied on top of the raw heatmap, because the statistically best
 * hour is not always the right answer:
 *  - never inside a quiet window (default 23:00–06:00),
 *  - at least `minGapHours` from anything already queued on the same channel,
 *    since two posts an hour apart cannibalise each other's distribution,
 *  - spread across distinct days so the queue does not clump.
 */
export function suggestSlots(
  db: Database,
  brandId: string,
  opts: {
    count?: number;
    channel?: ChannelId;
    from?: Date;
    minGapHours?: number;
    quietStart?: number;
    quietEnd?: number;
  } = {},
): SlotSuggestion[] {
  const { count = 5, channel, from = new Date(), minGapHours = 6, quietStart = 23, quietEnd = 6 } = opts;
  const heat = buildHeatmap(db, brandId, channel);
  // Nothing published yet, so every hour is equally unproven. Ranking them anyway
  // would hand back arbitrary times carrying a "reason" line that implies history
  // we do not have; return nothing and let the UI say so.
  if (!heat.length) return [];

  const zone = zoneOf(db, brandId);
  const best = new Map<string, HeatCell>();
  for (const c of heat) best.set(`${c.day}-${c.hour}`, c);

  const queued = db.posts
    .filter((p) => p.brandId === brandId && p.scheduledAt && ["scheduled", "approved"].includes(p.status))
    .map((p) => new Date(p.scheduledAt!).getTime());

  const out: SlotSuggestion[] = [];
  const usedDays = new Set<string>();

  // Walk forward hour by hour for 21 days and score every candidate slot.
  const candidates: Array<{ t: Date; cell: HeatCell }> = [];
  for (let h = 1; h <= 24 * 21; h++) {
    // Land on the hour where the brand is: "13:33:47" reads as a bug, not a slot.
    const raw = from.getTime() + h * 3600_000;
    const local = localClock(raw, zone);
    const t = new Date(raw - raw % 1000 - (local.getUTCMinutes() * 60 + local.getUTCSeconds()) * 1000);
    const hour = local.getUTCHours();
    if (quietStart > quietEnd ? hour >= quietStart || hour < quietEnd : hour >= quietStart && hour < quietEnd) continue;
    const cell = best.get(`${local.getUTCDay()}-${hour}`);
    if (!cell) continue;
    candidates.push({ t, cell });
  }

  candidates.sort((a, b) => b.cell.score - a.cell.score || a.t.getTime() - b.t.getTime());

  for (const { t, cell } of candidates) {
    if (out.length >= count) break;
    const dayKey = t.toISOString().slice(0, 10);
    if (usedDays.has(dayKey)) continue;
    const tooClose =
      queued.some((q) => Math.abs(q - t.getTime()) < minGapHours * 3600_000) ||
      out.some((s) => Math.abs(new Date(s.isoTime).getTime() - t.getTime()) < minGapHours * 3600_000);
    if (tooClose) continue;

    usedDays.add(dayKey);
    out.push({
      isoTime: t.toISOString(),
      day: cell.day,
      hour: cell.hour,
      score: cell.score,
      confidence: cell.confidence,
      reason:
        cell.samples >= 2
          ? `${cell.samples} past posts in this slot averaged ${cell.raw.toFixed(1)}% engagement`
          : `Extrapolated from neighbouring slots — only ${cell.samples} past post here`,
    });
  }
  return out.sort((a, b) => a.isoTime.localeCompare(b.isoTime));
}

export const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
