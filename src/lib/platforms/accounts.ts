import type { ChannelId } from "../types";
import { metaGraph } from "./meta";
import { call } from "./http";
import { bskyLogin, telegramApi } from "./direct";

/** Accounts that can be connected without a developer app of their own. */

export interface FoundAccount { channel: ChannelId; externalId: string; handle: string; accessToken: string; followers: number }

/** Every Page the company's own login manages, and the Instagram account on each. */
export async function metaAccounts(): Promise<FoundAccount[]> {
  const token = process.env.META_SYSTEM_USER_TOKEN?.trim();
  if (!token) return [];
  const out: FoundAccount[] = [];
  let after = "";
  for (let i = 0; i < 10; i++) {
    const page = (await metaGraph("me/accounts", {
      token,
      params: { fields: "id,name,access_token,followers_count,instagram_business_account{id,username,followers_count}", limit: "50", ...(after ? { after } : {}) },
    })) as {
      data?: Array<{ id: string; name: string; access_token?: string; followers_count?: number; instagram_business_account?: { id: string; username?: string; followers_count?: number } }>;
      paging?: { next?: string; cursors?: { after?: string } };
    };
    for (const p of page.data ?? []) {
      if (!p.access_token) continue;
      out.push({ channel: "facebook", externalId: p.id, handle: p.name, accessToken: p.access_token, followers: p.followers_count ?? 0 });
      const ig = p.instagram_business_account;
      if (ig) out.push({ channel: "instagram", externalId: ig.id, handle: ig.username ? `@${ig.username}` : p.name, accessToken: p.access_token, followers: ig.followers_count ?? 0 });
    }
    after = page.paging?.next ? page.paging.cursors?.after ?? "" : "";
    if (!after) break;
  }
  return out;
}

/** Check what was typed with the network itself, then describe the account. */
export async function verifyDirect(channel: ChannelId, id: string, secret: string): Promise<FoundAccount> {
  if (channel === "telegram") {
    if (!/^\d+:[\w-]{30,}$/.test(secret)) throw new Error("That does not look like a Telegram bot token.");
    if (!/^(@\w{4,}|-?\d{5,})$/.test(id)) throw new Error("Enter the channel as @name.");
    const chat = await call<{ result: { id: number; title?: string; username?: string } }>("Telegram", `${telegramApi(secret, "getChat")}?chat_id=${encodeURIComponent(id)}`);
    const me = await call<{ result: { id: number } }>("Telegram", telegramApi(secret, "getMe"));
    const member = await call<{ result: { status: string; can_post_messages?: boolean } }>("Telegram", `${telegramApi(secret, "getChatMember")}?chat_id=${chat.result.id}&user_id=${me.result.id}`);
    if (!["administrator", "creator"].includes(member.result.status)) throw new Error("Make the bot an administrator of the channel first.");
    return { channel, externalId: String(chat.result.id), handle: chat.result.username ? `@${chat.result.username}` : chat.result.title ?? id, accessToken: secret, followers: 0 };
  }
  if (channel === "discord") {
    // Only ever call Discord with this: a typed address must not reach anything else.
    const m = /^https:\/\/(?:discord|discordapp)\.com\/api\/(?:v\d+\/)?webhooks\/(\d+)\/([\w-]+)$/.exec(secret);
    if (!m) throw new Error("Paste the full address Discord gives you for the channel.");
    const url = `https://discord.com/api/v10/webhooks/${m[1]}/${m[2]}`;
    const hook = await call<{ name?: string }>("Discord", url);
    return { channel, externalId: m[1], handle: hook.name ?? "Discord channel", accessToken: url, followers: 0 };
  }
  if (channel === "bluesky") {
    const s = await bskyLogin(id.replace(/^@/, ""), secret);
    return { channel, externalId: s.did, handle: `@${s.handle}`, accessToken: secret, followers: 0 };
  }
  throw new Error("That network is connected with its own sign-in button.");
}
