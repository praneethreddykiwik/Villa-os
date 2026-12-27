import { cookies } from "next/headers";
import { apiError, apiFail, apiOk } from "@/lib/auth/http";
import { requireSession } from "@/lib/auth/session";
import { serverClient } from "@/lib/supabase/client";

export const dynamic = "force-dynamic";

/**
 * A short-lived pass for the team chat, which listens to the database directly.
 *
 * The session cookie holds the refresh token and stays out of reach of scripts.
 * This hands over only the access token, which expires within the hour and is
 * limited by the database's own row rules.
 */
export async function GET() {
  try {
    const session = await requireSession();
    const { data } = await serverClient(await cookies()).auth.getSession();
    if (!data.session) return apiFail("Sign in to continue.", 401);
    return apiOk({ userId: session.userId, accessToken: data.session.access_token, expiresAt: data.session.expires_at ?? 0 });
  } catch (e) {
    return apiError(e);
  }
}
