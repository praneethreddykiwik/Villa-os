"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import type { ChannelId } from "@/lib/types";
import { Button } from "./ui";

/** Networks that connect on this page instead of through a sign-in window. */
const FORMS: Partial<Record<ChannelId, { id?: { label: string; placeholder: string }; secret: { label: string }; help: string }>> = {
  telegram: {
    id: { label: "Channel", placeholder: "@yourchannel" }, secret: { label: "Bot token" },
    help: "In Telegram, message @BotFather and send /newbot. Copy the token it gives you, then add the new bot to your channel as an administrator.",
  },
  discord: { secret: { label: "Channel address" }, help: "In Discord, open the channel's settings, then Integrations, Webhooks, New Webhook, Copy Webhook URL." },
  bluesky: {
    id: { label: "Handle", placeholder: "name.bsky.social" }, secret: { label: "App password" },
    help: "In Bluesky, open Settings, Privacy and security, App passwords, and add one. Do not use your normal password.",
  },
};
export const canConnectHere = (c: ChannelId) => c === "facebook" || c === "instagram" || Boolean(FORMS[c]);

interface Found { channel: ChannelId; externalId: string; handle: string; followers: number; connected: boolean }

export function ConnectForm({ channel, brandId, onDone }: { channel: ChannelId; brandId: string; onDone: (handle: string) => void }) {
  const form = FORMS[channel];
  const [found, setFound] = useState<Found[] | null>(null);
  const [id, setId] = useState("");
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (form) return;
    let gone = false;
    fetch("/api/connections/accounts")
      .then((r) => r.json())
      .then((j) => { if (gone) return; if (j.ok) setFound(j.accounts.filter((a: Found) => a.channel === channel)); else { setFound([]); setError(j.error); } })
      .catch(() => { if (!gone) { setFound([]); setError("Your accounts could not be loaded. Please try again."); } });
    return () => { gone = true; };
  }, [channel, form]);

  async function connect(externalId: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/connections/accounts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ brandId, channel, externalId, secret }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) setError(json.error ?? "The account could not be connected.");
      else onDone(json.handle);
    } catch {
      setError("The connection dropped. Please try again.");
    } finally {
      setBusy(false);
      setSecret("");
    }
  }

  const input = "mt-1 w-full rounded-[9px] border border-ink-700 bg-ink-850 px-3 py-2 text-[15px] text-mist-100 outline-none focus:border-brand-500";
  return (
    <div className="border-t border-ink-700 p-3">
      {form ? (
        <form className="max-w-md space-y-3" onSubmit={(e) => { e.preventDefault(); void connect(id); }}>
          <p className="text-[14px] leading-relaxed text-mist-300">{form.help}</p>
          {form.id && <label className="block text-[13px] font-medium text-mist-300">{form.id.label}<input required value={id} onChange={(e) => setId(e.target.value)} placeholder={form.id.placeholder} className={input} /></label>}
          <label className="block text-[13px] font-medium text-mist-300">{form.secret.label}<input required type="password" autoComplete="off" value={secret} onChange={(e) => setSecret(e.target.value)} className={input} /></label>
          <Button size="sm" disabled={busy}>{busy && <Loader2 size={14} className="animate-spin" />}Check and connect</Button>
        </form>
      ) : found === null ? (
        <p className="flex items-center gap-2 text-[14px] text-mist-300"><Loader2 size={14} className="animate-spin" /> Looking for your accounts</p>
      ) : (
        <ul className="space-y-2">
          {found.map((a) => (
            <li key={a.externalId} className="flex flex-wrap items-center gap-3 text-[14px]">
              <span className="font-medium text-mist-100">{a.handle}</span>
              <span className="text-mist-400">{a.followers.toLocaleString("en-IN")} followers</span>
              <Button size="sm" className="ml-auto" disabled={busy} onClick={() => connect(a.externalId)}>{a.connected ? "Reconnect" : "Use this account"}</Button>
            </li>
          ))}
          {!found.length && !error && <li className="text-[14px] text-mist-300">No {channel === "facebook" ? "Pages" : "Instagram accounts"} were found. Give your company login access to it in Facebook business settings, then try again.</li>}
        </ul>
      )}
      {error && <p role="alert" className="mt-2 text-[14px] text-bad-400">{error}</p>}
    </div>
  );
}
