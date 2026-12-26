/**
 * The identity service could not be reached, as opposed to it saying no.
 *
 * Reporting an outage as a wrong password sends staff off to reset passwords
 * that were never the problem. Saying so reveals nothing about any address: the
 * answer is the same for every one, because no address was looked up.
 */
export function isOutage(error: { name?: string; status?: number } | null | undefined): boolean {
  if (!error) return false;
  return error.name === "AuthRetryableFetchError" || error.status === 0 || (error.status ?? 0) >= 500;
}

/**
 * Give the identity service a few seconds, then stop waiting.
 *
 * With the service unreachable the auth client retries a stale session for
 * about 25 seconds, which is also where the host kills middleware. Everyone
 * with an old login cookie got a timeout page instead of the sign-in screen.
 */
export async function withinDeadline<T>(work: Promise<T>, ms = 6000): Promise<T | "timeout"> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<"timeout">((resolve) => {
    timer = setTimeout(() => resolve("timeout"), ms);
  });
  // The loser keeps running; a late rejection must not surface as unhandled.
  work.catch(() => {});
  try {
    return await Promise.race([work, deadline]);
  } finally {
    clearTimeout(timer);
  }
}
