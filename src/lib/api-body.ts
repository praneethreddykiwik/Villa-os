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
