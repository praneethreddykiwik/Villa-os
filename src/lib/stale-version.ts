/**
 * A tab that was open while a new version was published still runs the old one.
 * The old files are gone from the server, so its next step fails: a missing
 * chunk, or a sign-in form whose server action no longer exists. The page is
 * not broken, only out of date, and loading it again fixes it.
 */
const STALE = [
  /ChunkLoadError/i,
  /Loading (CSS )?chunk .+ failed/i,
  /dynamically imported module/i,
  /Importing a module script failed/i,
  /Server Action .+ was not found/i,
  /Failed to find Server Action/i,
  /UnrecognizedActionError/,
];

export function isStaleVersionError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const { name, message } = error as { name?: unknown; message?: unknown };
  const text = `${typeof name === "string" ? name : ""}: ${typeof message === "string" ? message : ""}`;
  return STALE.some((re) => re.test(text));
}

const KEY = "reloaded-for-new-version";
const QUIET_MS = 60_000;

/** True when it is safe to reload: not again within a minute, or a real fault would loop. */
export function mayReload(store: Pick<Storage, "getItem" | "setItem">, now: number): boolean {
  try {
    const last = Number(store.getItem(KEY) ?? 0);
    if (last && now - last < QUIET_MS) return false;
    store.setItem(KEY, String(now));
    return true;
  } catch {
    return false; // storage blocked: without a memory of the last try, do not risk a loop
  }
}

/** Reloads once if the error came from an outdated tab. Returns whether it did. */
export function reloadIfStale(error: unknown): boolean {
  if (!isStaleVersionError(error)) return false;
  try {
    if (!mayReload(window.sessionStorage, Date.now())) return false;
  } catch {
    return false;
  }
  window.location.reload();
  return true;
}
