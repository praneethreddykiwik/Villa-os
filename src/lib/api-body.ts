/**
 * The JSON body of a request, or an empty object when it is missing or damaged.
 *
 * `await req.json()` throws on a half-sent request, and most handlers let that
 * out as a server error. Read this way, a damaged request simply has none of
 * the fields, and the handler's own check answers with a normal "not found" or
 * "missing" reply.
 */
export async function readBody<T extends object>(req: Request): Promise<Partial<T>> {
  try {
    const body: unknown = await req.json();
    return body && typeof body === "object" ? (body as Partial<T>) : {};
  } catch {
    return {};
  }
}

/**
 * The first of these fields that is present but is not plain text, or null.
 *
 * An object saved where a name belongs does not fail when it is saved; it fails
 * later, on every screen that tries to show it, for everybody.
 */
export function notText(body: object, ...fields: string[]): string | null {
  const b = body as Record<string, unknown>;
  return fields.find((f) => b[f] !== undefined && b[f] !== null && typeof b[f] !== "string") ?? null;
}
