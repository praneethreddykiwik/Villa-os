/** One HTTP call to a network, with its own wording kept in the error. */
export class NetworkError extends Error {
  constructor(message: string, readonly status: number, readonly sent = true) {
    super(message);
  }
}

/**
 * True only when no connection was ever made. A timeout or a dropped connection
 * may have struck after the network received the post.
 */
export function neverLeft(e: unknown): boolean {
  const code = (e as { cause?: { code?: string } }).cause?.code ?? "";
  return ["ENOTFOUND", "ECONNREFUSED", "EAI_AGAIN", "UND_ERR_CONNECT_TIMEOUT", "EHOSTUNREACH", "ENETUNREACH"].includes(code);
}

function reason(body: unknown): string | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  const nested = b.error && typeof b.error === "object" ? (b.error as Record<string, unknown>).message : null;
  for (const v of [nested, b.description, b.message, b.detail, b.error_description, b.error]) {
    if (typeof v === "string" && v.trim()) return v.slice(0, 300);
  }
  return null;
}

export async function call<T = Record<string, unknown>>(label: string, url: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { cache: "no-store", ...init, signal: init.signal ?? AbortSignal.timeout(60_000) });
  } catch (e) {
    throw new NetworkError(`${label} could not be reached: ${(e as Error).message}`, 0, !neverLeft(e));
  }
  const text = await res.text().catch(() => "");
  let body: unknown = {};
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    /* not JSON: an outage page, reported by its status below */
  }
  if (!res.ok) throw new NetworkError(`${label}: ${reason(body) ?? `HTTP ${res.status}`}`, res.status);
  return body as T;
}

export const json = (body: unknown, headers: Record<string, string> = {}): RequestInit => ({
  method: "POST",
  headers: { "content-type": "application/json", ...headers },
  body: JSON.stringify(body),
});

/** Worth another try: too many requests, or the network itself was down. */
export function transient(e: unknown): boolean {
  const s = (e as { status?: number }).status;
  return s === 0 || s === 429 || (s !== undefined && s >= 500);
}

/**
 * The same question for the call that creates the post. A server error there may
 * have arrived after the post was made, so only a refusal (429) or a request
 * that never left is safe to repeat.
 */
export function transientCreate(e: unknown): boolean {
  const err = e as { status?: number; sent?: boolean };
  return err.status === 429 || (err.status === 0 && err.sent === false);
}

export async function download(url: string): Promise<{ bytes: Buffer; type: string }> {
  const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(120_000) }).catch((e) => {
    throw new NetworkError(`The media file could not be read: ${(e as Error).message}`, 0, false);
  });
  if (!res.ok) throw new NetworkError(`The media file could not be read (HTTP ${res.status})`, res.status);
  return { bytes: Buffer.from(await res.arrayBuffer()), type: res.headers.get("content-type") ?? "application/octet-stream" };
}
