import { mutate, read } from "../db";
import type { ChannelId, Connection } from "../types";
import { call } from "./http";
import { pinterestAuth } from "./exchange";

/**
 * Keep a connection signed in.
 *
 * Google sign-ins last an hour, X two, TikTok a day. Nothing used the refresh
 * token that came with them, so a post scheduled for tomorrow always failed.
 * This swaps the token shortly before it is needed.
 */

type Grant = { access_token?: string; refresh_token?: string; expires_in?: number };
const form = (params: Record<string, string>, headers: Record<string, string> = {}): RequestInit => ({
  method: "POST",
  headers: { "content-type": "application/x-www-form-urlencoded", ...headers },
  body: new URLSearchParams(params).toString(),
});
const e = (k: string) => process.env[k] ?? "";

const google = (id: string, secret: string) => (c: Connection) =>
  call<Grant>("Google", "https://oauth2.googleapis.com/token", form({ client_id: e(id), client_secret: e(secret), grant_type: "refresh_token", refresh_token: c.refreshToken! }));

const REFRESH: Partial<Record<ChannelId, (c: Connection) => Promise<Grant>>> = {
  youtube: google("GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"),
  google_business: google("GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"),
  google_ads: google("GOOGLE_ADS_CLIENT_ID", "GOOGLE_ADS_CLIENT_SECRET"),
  tiktok: (c) =>
    call<Grant>("TikTok", "https://open.tiktokapis.com/v2/oauth/token/", form({ client_key: e("TIKTOK_CLIENT_KEY"), client_secret: e("TIKTOK_CLIENT_SECRET"), grant_type: "refresh_token", refresh_token: c.refreshToken! })),
  x: (c) =>
    call<Grant>("X", "https://api.twitter.com/2/oauth2/token", form(
      { grant_type: "refresh_token", refresh_token: c.refreshToken! },
      { authorization: `Basic ${Buffer.from(`${e("X_CLIENT_ID")}:${e("X_CLIENT_SECRET")}`).toString("base64")}` },
    )),
  linkedin: (c) =>
    call<Grant>("LinkedIn", "https://www.linkedin.com/oauth/v2/accessToken", form({ grant_type: "refresh_token", refresh_token: c.refreshToken!, client_id: e("LINKEDIN_CLIENT_ID"), client_secret: e("LINKEDIN_CLIENT_SECRET") })),
  pinterest: (c) =>
    call<Grant>("Pinterest", "https://api.pinterest.com/v5/oauth/token", form({ grant_type: "refresh_token", refresh_token: c.refreshToken! }, { authorization: pinterestAuth() })),
  // Threads renews the token itself; there is no separate refresh token.
  threads: (c) =>
    call<Grant>("Threads", `https://graph.threads.net/refresh_access_token?${new URLSearchParams({ grant_type: "th_refresh_token", access_token: c.accessToken! })}`),
};

/** Threads tokens last 60 days and can only be renewed while alive, so start early. */
const lead = (channel: ChannelId) => (channel === "threads" ? 10 * 86_400_000 : 5 * 60_000);

/** The connection, with a token that is good right now. Marks it expired when it cannot be renewed. */
export async function freshConnection(id: string): Promise<Connection | undefined> {
  const c = read().connections.find((x) => x.id === id);
  if (!c?.accessToken || !c.tokenExpiresAt) return c;
  const left = Date.parse(c.tokenExpiresAt) - Date.now();
  if (left > lead(c.channel)) return c;

  const renew = c.refreshToken || c.channel === "threads" ? REFRESH[c.channel] : undefined;
  let problem = "The sign-in for this account has expired. Connect it again.";
  if (renew) {
    try {
      const g = await renew(c);
      if (!g.access_token) throw Object.assign(new Error("no token returned"), { status: 400 });
      return mutate((db) => {
        const row = db.connections.find((x) => x.id === id);
        if (!row) return undefined;
        row.accessToken = g.access_token;
        if (g.refresh_token) row.refreshToken = g.refresh_token;
        row.tokenExpiresAt = g.expires_in ? new Date(Date.now() + g.expires_in * 1000).toISOString() : undefined;
        row.status = "connected";
        row.lastError = undefined;
        return row;
      });
    } catch (err) {
      const status = (err as { status?: number }).status ?? 0;
      // An outage is not a refusal. If the current token still works, use it.
      if (status === 0 || status === 429 || status >= 500) {
        if (left > 0) return c;
        problem = "The account's sign-in could not be renewed just now.";
        return { ...c, status: "error", lastError: problem };
      }
    }
  }
  if (left > 0) return c;
  return mutate((db) => {
    const row = db.connections.find((x) => x.id === id);
    if (row) {
      row.status = "expired";
      row.lastError = problem;
    }
    return row;
  });
}
