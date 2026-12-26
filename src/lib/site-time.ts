/** Where the villas, the sales team and the buyers are. */
const ZONE = "Asia/Kolkata";

/**
 * " (11:00 am in Hyderabad)" for someone looking from another time zone, and
 * nothing for someone already on Hyderabad time. Browser only.
 */
export function hyderabadNote(iso: string): string {
  if (["Asia/Kolkata", "Asia/Calcutta"].includes(Intl.DateTimeFormat().resolvedOptions().timeZone)) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return ` (${d.toLocaleString("en-IN", { timeZone: ZONE, weekday: "short", hour: "numeric", minute: "2-digit" })} in Hyderabad)`;
}
