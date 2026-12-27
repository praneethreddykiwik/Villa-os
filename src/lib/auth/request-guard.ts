/**
 * Checks on where a request came from and where it may be sent next.
 * No imports, so the edge middleware can use it too.
 */

/**
 * False when another website made this browser send the request.
 *
 * SameSite cookies already stop most of that. This is the second lock, for old
 * browsers and for sibling subdomains, which count as the same site. A request
 * with neither header is a server or a script: it cannot be riding on somebody
 * else's browser, and it still has to bring its own credentials.
 */
export function isSameOrigin(req: { headers: Headers }): boolean {
  const site = req.headers.get("sec-fetch-site");
  if (site === "cross-site" || site === "same-site") return false;
  const origin = req.headers.get("origin");
  if (!origin) return true;
  const host = (req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "").split(",")[0]!.trim();
  try {
    return new URL(origin).host === host;
  } catch {
    return false; // "null", from a sandboxed frame
  }
}

/** An internal path, or the fallback. Browsers read "/\evil.example" as another website. */
export function safeNext(value: unknown, fallback = "/ops"): string {
  const raw = typeof value === "string" ? value : "";
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) return fallback;
  // Browsers strip these before parsing, which would let the checks above be stepped over.
  if (/[\x00-\x1f\x7f\s]/.test(raw)) return fallback;
  return raw;
}

/**
 * The session cookie is for the server only. The library's default leaves it
 * readable by any script on the page, refresh token included.
 */
export const SESSION_COOKIE = { httpOnly: true, sameSite: "lax", path: "/", secure: Boolean(process.env.VERCEL) } as const;
