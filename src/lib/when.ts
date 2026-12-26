/**
 * Dates and times as this business reads them: Hyderabad time, day first.
 *
 * Written out by hand on purpose. The built-in formatter spells "pm" and "Sept"
 * differently on the server and in the browser, and any difference makes the
 * page draw itself twice. India has no daylight saving, so a fixed offset is
 * exact.
 */
const OFFSET = 330 * 60_000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

type When = string | number | Date;

function local(at: When): Date | null {
  const t = new Date(at).getTime();
  return Number.isNaN(t) ? null : new Date(t + OFFSET);
}

/** "26 Dec" */
export function dayMonth(at: When): string {
  const d = local(at);
  return d ? `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}` : "";
}

/** "26 Dec 2026" */
export function dayMonthYear(at: When): string {
  const d = local(at);
  return d ? `${dayMonth(at)} ${d.getUTCFullYear()}` : "";
}

/** "Saturday, 26 Dec" */
export function weekdayDay(at: When): string {
  const d = local(at);
  return d ? `${DAYS[d.getUTCDay()]}, ${dayMonth(at)}` : "";
}

/** "5:36 pm", or "5:36:04 pm" */
export function clock(at: When, seconds = false): string {
  const d = local(at);
  if (!d) return "";
  const two = (n: number) => String(n).padStart(2, "0");
  const h = d.getUTCHours();
  return `${h % 12 || 12}:${two(d.getUTCMinutes())}${seconds ? `:${two(d.getUTCSeconds())}` : ""} ${h < 12 ? "am" : "pm"}`;
}

/** "26 Dec, 5:36 pm" */
export function stamp(at: When): string {
  return local(at) ? `${dayMonth(at)}, ${clock(at)}` : "";
}

/** "26 Dec 2026, 5:36 pm" */
export function fullStamp(at: When): string {
  return local(at) ? `${dayMonthYear(at)}, ${clock(at)}` : "";
}

/**
 * The instant a person meant when they typed a date and time into a form.
 *
 * A `datetime-local` field sends "2027-01-11T10:30" with no zone, and
 * `new Date()` then reads it in the server's zone. The live server runs on UTC,
 * so a 10:30 am follow-up was stored as 4:00 pm. A value that already carries a
 * zone is left alone. Returns null when it is not a date.
 */
export function fromInput(value: string | Date): Date | null {
  const raw = value instanceof Date ? value : value.trim();
  const bare = typeof raw === "string" && /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?)?$/.test(raw);
  const d = new Date(bare ? `${raw.includes("T") ? raw : `${raw}T00:00`}+05:30` : raw);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** The same instant as a `datetime-local` value, in Hyderabad time. */
export function toInput(at: When): string {
  return local(at)?.toISOString().slice(0, 16) ?? "";
}

const DAY = 86_400_000;

/** "2026-12-26": the Hyderabad calendar day an instant falls on. */
export function dayKey(at: When): string {
  return local(at)?.toISOString().slice(0, 10) ?? "";
}

/** Midnight in Hyderabad at the start of that day. */
export function dayStart(at: When): Date {
  const t = new Date(at).getTime() + OFFSET;
  return new Date(Math.floor(t / DAY) * DAY - OFFSET);
}

/** Weekday (0 is Sunday) and hour as a clock in Hyderabad shows them. */
export function weekHour(at: When): { day: number; hour: number } {
  const d = new Date(new Date(at).getTime() + OFFSET);
  return { day: d.getUTCDay(), hour: d.getUTCHours() };
}

/** The next time that weekday and hour come round, never today; `weeks` later still if asked. */
export function nextWeekHour(day: number, hour: number, weeks = 0, now: When = Date.now()): Date {
  const ahead = (day - weekHour(now).day + 7) % 7 || 7;
  return new Date(dayStart(now).getTime() + (ahead + weeks * 7) * DAY + hour * 3_600_000);
}
