#!/usr/bin/env node
/**
 * Checks the official WhatsApp connection, one line per requirement.
 *
 *   npm run whatsapp:check                 read-only
 *   npm run whatsapp:check -- --subscribe  also switches on incoming messages
 *
 * Reads the same settings as the app and never prints a secret.
 */
const env = (k) => process.env[k]?.trim() || "";
const token = env("WHATSAPP_ACCESS_TOKEN") || env("META_SYSTEM_USER_TOKEN");
const version = env("WHATSAPP_API_VERSION") || env("META_GRAPH_VERSION") || "v23.0";
const phone = env("WHATSAPP_PHONE_NUMBER_ID");
const waba = env("WHATSAPP_BUSINESS_ACCOUNT_ID");
const appUrl = (env("NEXT_PUBLIC_APP_URL") || env("PUBLIC_BASE_URL")).replace(/\/+$/, "");
let failed = 0;

const line = (ok, label, detail = "") => {
  if (!ok) failed += 1;
  console.log(`${ok ? "OK  " : "TODO"}  ${label}${detail ? `: ${detail}` : ""}`);
};

async function graph(path, method = "GET") {
  try {
    const res = await fetch(`https://graph.facebook.com/${version}/${path}`, {
      method, headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000),
    });
    const json = await res.json();
    return res.ok ? { ok: true, json } : { ok: false, error: json.error?.message?.split(". ")[0] ?? `HTTP ${res.status}` };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

line(env("WHATSAPP_PROVIDER") === "meta", "WHATSAPP_PROVIDER is meta", env("WHATSAPP_PROVIDER") || "not set");
line(env("PLATFORM_DRIVER") === "live", "PLATFORM_DRIVER is live", env("PLATFORM_DRIVER") || "not set");
line(Boolean(env("WHATSAPP_VERIFY_TOKEN")), "WHATSAPP_VERIFY_TOKEN is set");
line(Boolean(env("WHATSAPP_APP_SECRET") || env("META_APP_SECRET")), "App secret is set");
line(Boolean(token), "Access token is set");

if (token) {
  const debug = await graph(`debug_token?input_token=${encodeURIComponent(token)}`);
  const d = debug.json?.data;
  line(Boolean(d?.is_valid), "Access token is accepted", d?.expires_at === 0 ? "never expires" : debug.error ?? "");
  for (const s of ["whatsapp_business_messaging", "whatsapp_business_management"]) {
    line(Boolean(d?.scopes?.includes(s)), `Token may use ${s}`);
  }
}

if (token && waba) {
  const acc = await graph(`${waba}?fields=name,account_review_status`);
  line(acc.ok, "WhatsApp business account is assigned to the token", acc.ok ? `${acc.json.name} (${acc.json.account_review_status})` : acc.error);
  if (acc.ok) {
    const nums = await graph(`${waba}/phone_numbers?fields=id,display_phone_number,verified_name,quality_rating`);
    for (const n of nums.json?.data ?? []) {
      console.log(`      number ${n.display_phone_number}, ${n.verified_name}, id ${n.id}${n.id === phone ? "  <- in use" : ""}`);
    }
    if (process.argv.includes("--subscribe")) {
      const sub = await graph(`${waba}/subscribed_apps`, "POST");
      line(sub.ok, "Subscribed this app to incoming messages", sub.error);
    }
    const subs = await graph(`${waba}/subscribed_apps`);
    line(Boolean(subs.json?.data?.some((a) => !env("META_APP_ID") || a.whatsapp_business_api_data?.id === env("META_APP_ID"))), "Incoming messages are switched on");
  }
} else line(false, "WHATSAPP_BUSINESS_ACCOUNT_ID is set");

if (token && phone) {
  const p = await graph(`${phone}?fields=display_phone_number,verified_name,code_verification_status,name_status,platform_type`);
  line(p.ok, "Phone number is reachable", p.ok ? `${p.json.display_phone_number}, ${p.json.verified_name}, ${p.json.platform_type}` : p.error);
} else line(false, "WHATSAPP_PHONE_NUMBER_ID is set");

if (appUrl.startsWith("https://") && env("WHATSAPP_VERIFY_TOKEN")) {
  const url = `${appUrl}/api/osf/whatsapp`;
  try {
    const q = new URLSearchParams({ "hub.mode": "subscribe", "hub.verify_token": env("WHATSAPP_VERIFY_TOKEN"), "hub.challenge": "12345" });
    const res = await fetch(`${url}?${q}`, { signal: AbortSignal.timeout(15_000) });
    line(res.ok && (await res.text()) === "12345", "Live site answers Meta's check", res.ok ? url : `${url} answered ${res.status}`);
  } catch (e) {
    line(false, "Live site answers Meta's check", e.message);
  }
} else line(false, "NEXT_PUBLIC_APP_URL is a public https address");

console.log(failed ? `\n${failed} to do.` : "\nWhatsApp is ready.");
process.exitCode = failed ? 1 : 0;
