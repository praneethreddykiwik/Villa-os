import type { ChannelId } from "../types";

/**
 * Connect flows.
 *
 * Each entry is everything a person needs to connect a channel: the exact scopes
 * we ask for and why, the authorize URL, and what breaks if the token lapses.
 * Scope lists live here rather than being scattered through the adapters, because
 * "why does this app want that permission?" is a question clients actually ask.
 */

export interface ConnectSpec {
  channel: ChannelId;
  label: string;
  color: string;
  /** What the connection unlocks, in plain words. */
  unlocks: string[];
  scopes: string[];
  /** OAuth authorize endpoint; params filled from env at click time. */
  authorizeUrl: (redirectUri: string) => string;
  envVars: string[];
  /** Extra setup that is not OAuth — webhooks, business verification, etc. */
  notes?: string[];
}

const META_OAUTH = "https://www.facebook.com/v23.0/dialog/oauth";

export const CONNECT_SPECS: ConnectSpec[] = [
  {
    channel: "instagram",
    label: "Instagram",
    color: "#E1306C",
    unlocks: ["Publish feed, reels, stories and carousels", "Read insights", "Pull comments and mentions into the inbox"],
    scopes: ["instagram_basic", "instagram_content_publish", "instagram_manage_insights", "instagram_manage_comments", "pages_show_list"],
    authorizeUrl: (r) =>
      `${META_OAUTH}?client_id=${encodeURIComponent(process.env.META_APP_ID ?? "")}&redirect_uri=${encodeURIComponent(r)}&response_type=code&scope=instagram_basic,instagram_content_publish,instagram_manage_insights,instagram_manage_comments,pages_show_list`,
    envVars: ["META_APP_ID", "META_APP_SECRET"],
    notes: ["Requires an Instagram *Business* or *Creator* account linked to a Facebook Page."],
  },
  {
    channel: "facebook",
    label: "Facebook Pages",
    color: "#1877F2",
    unlocks: ["Publish posts, photo sets, reels and stories", "Read page insights", "Comments into the inbox"],
    scopes: ["pages_manage_posts", "pages_read_engagement", "pages_manage_engagement", "read_insights", "pages_show_list"],
    authorizeUrl: (r) =>
      `${META_OAUTH}?client_id=${encodeURIComponent(process.env.META_APP_ID ?? "")}&redirect_uri=${encodeURIComponent(r)}&response_type=code&scope=pages_manage_posts,pages_read_engagement,pages_manage_engagement,read_insights`,
    envVars: ["META_APP_ID", "META_APP_SECRET"],
  },
  {
    channel: "whatsapp",
    label: "WhatsApp Business",
    color: "#25D366",
    unlocks: ["Two-way chat in the inbox", "Template broadcasts", "Lead capture straight into the board"],
    scopes: ["whatsapp_business_messaging", "whatsapp_business_management", "business_management"],
    authorizeUrl: (r) =>
      `${META_OAUTH}?client_id=${encodeURIComponent(process.env.META_APP_ID ?? "")}&redirect_uri=${encodeURIComponent(r)}&response_type=code&scope=whatsapp_business_messaging,whatsapp_business_management,business_management`,
    envVars: ["META_APP_ID", "META_APP_SECRET", "WHATSAPP_PHONE_NUMBER_ID", "WHATSAPP_VERIFY_TOKEN"],
    notes: [
      "Point the Meta webhook at /api/osf/whatsapp and use WHATSAPP_VERIFY_TOKEN as the verify token.",
      "Free-form replies only work within 24h of the customer's last message; outside that, an approved template is required.",
    ],
  },
  {
    channel: "tiktok",
    label: "TikTok",
    color: "#00F2EA",
    unlocks: ["Publish videos", "Read video analytics"],
    scopes: ["video.publish", "video.list", "user.info.basic"],
    authorizeUrl: (r) =>
      `https://www.tiktok.com/v2/auth/authorize/?client_key=${encodeURIComponent(process.env.TIKTOK_CLIENT_KEY ?? "")}&redirect_uri=${encodeURIComponent(r)}&response_type=code&scope=video.publish,video.list,user.info.basic`,
    envVars: ["TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET"],
    notes: ["Content posting requires an audited app; unaudited apps can only post to private accounts."],
  },
  {
    channel: "youtube",
    label: "YouTube",
    color: "#FF0000",
    unlocks: ["Upload Shorts", "Schedule via publishAt", "Read analytics", "Comments into the inbox"],
    scopes: ["https://www.googleapis.com/auth/youtube.upload", "https://www.googleapis.com/auth/youtube.force-ssl"],
    authorizeUrl: (r) =>
      `https://accounts.google.com/o/oauth2/v2/auth?client_id=${encodeURIComponent(process.env.GOOGLE_CLIENT_ID ?? "")}&redirect_uri=${encodeURIComponent(r)}&response_type=code&access_type=offline&prompt=consent&scope=${encodeURIComponent("https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.force-ssl")}`,
    envVars: ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"],
  },
  {
    channel: "linkedin",
    label: "LinkedIn",
    color: "#0A66C2",
    unlocks: ["Publish organisation posts", "Read follower and post analytics"],
    scopes: ["w_organization_social", "r_organization_social"],
    authorizeUrl: (r) =>
      `https://www.linkedin.com/oauth/v2/authorization?client_id=${encodeURIComponent(process.env.LINKEDIN_CLIENT_ID ?? "")}&redirect_uri=${encodeURIComponent(r)}&response_type=code&scope=w_organization_social%20r_organization_social`,
    envVars: ["LINKEDIN_CLIENT_ID", "LINKEDIN_CLIENT_SECRET"],
  },
  {
    channel: "x",
    label: "X",
    color: "#0F1419",
    unlocks: ["Publish text, photos and videos", "See likes and replies"],
    scopes: ["tweet.read", "tweet.write", "media.write", "users.read", "offline.access"],
    authorizeUrl: (r) =>
      `https://twitter.com/i/oauth2/authorize?client_id=${encodeURIComponent(process.env.X_CLIENT_ID ?? "")}&redirect_uri=${encodeURIComponent(r)}&response_type=code&scope=tweet.read%20tweet.write%20media.write%20users.read%20offline.access&code_challenge=challenge&code_challenge_method=plain`,
    envVars: ["X_CLIENT_ID", "X_CLIENT_SECRET"],
  },
  {
    channel: "google_business",
    label: "Google Business Profile",
    color: "#34A853",
    unlocks: ["Local posts", "Reviews and replies", "Search and Maps insights", "Q&A"],
    scopes: ["https://www.googleapis.com/auth/business.manage"],
    authorizeUrl: (r) =>
      `https://accounts.google.com/o/oauth2/v2/auth?client_id=${encodeURIComponent(process.env.GOOGLE_CLIENT_ID ?? "")}&redirect_uri=${encodeURIComponent(r)}&response_type=code&access_type=offline&prompt=consent&scope=${encodeURIComponent("https://www.googleapis.com/auth/business.manage")}`,
    envVars: ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"],
  },
  {
    channel: "threads",
    label: "Threads",
    color: "#4B5563",
    unlocks: ["Publish text, photos and videos", "See views, likes and replies"],
    scopes: ["threads_basic", "threads_content_publish", "threads_manage_insights", "threads_manage_replies", "threads_delete"],
    authorizeUrl: (r) =>
      `https://threads.net/oauth/authorize?client_id=${encodeURIComponent(process.env.THREADS_APP_ID ?? "")}&redirect_uri=${encodeURIComponent(r)}&response_type=code&scope=threads_basic,threads_content_publish,threads_manage_insights,threads_manage_replies,threads_delete`,
    envVars: ["THREADS_APP_ID", "THREADS_APP_SECRET"],
  },
  {
    channel: "pinterest",
    label: "Pinterest",
    color: "#E60023",
    unlocks: ["Publish photo pins with a link to your site"],
    scopes: ["boards:read", "pins:read", "pins:write", "user_accounts:read"],
    authorizeUrl: (r) =>
      `https://www.pinterest.com/oauth/?client_id=${encodeURIComponent(process.env.PINTEREST_APP_ID ?? "")}&redirect_uri=${encodeURIComponent(r)}&response_type=code&scope=boards:read,pins:read,pins:write,user_accounts:read`,
    envVars: ["PINTEREST_APP_ID", "PINTEREST_APP_SECRET"],
  },
  {
    channel: "telegram",
    label: "Telegram channel",
    color: "#229ED9",
    unlocks: ["Publish text, photos and videos to your channel", "Correct or take down posts"],
    scopes: [],
    authorizeUrl: () => "",
    envVars: [],
  },
  {
    channel: "discord",
    label: "Discord",
    color: "#5865F2",
    unlocks: ["Publish text, photos and short videos", "Correct or take down posts"],
    scopes: [],
    authorizeUrl: () => "",
    envVars: [],
  },
  {
    channel: "bluesky",
    label: "Bluesky",
    color: "#0085FF",
    unlocks: ["Publish text and photos", "See likes and replies"],
    scopes: [],
    authorizeUrl: () => "",
    envVars: [],
  },
  {
    channel: "meta_ads",
    label: "Meta Ads",
    color: "#0866FF",
    unlocks: ["Campaign, ad set and ad insights", "Budget and status writes", "Boost organic posts"],
    scopes: ["ads_read", "ads_management", "business_management"],
    authorizeUrl: (r) =>
      `${META_OAUTH}?client_id=${encodeURIComponent(process.env.META_APP_ID ?? "")}&redirect_uri=${encodeURIComponent(r)}&response_type=code&scope=ads_read,ads_management,business_management`,
    envVars: ["META_APP_ID", "META_APP_SECRET", "META_AD_ACCOUNT_ID"],
  },
  {
    channel: "google_ads",
    label: "Google Ads",
    color: "#FBBC04",
    unlocks: ["Campaign and keyword performance", "Budget changes", "Blended ROAS with Meta"],
    scopes: ["https://www.googleapis.com/auth/adwords"],
    authorizeUrl: (r) =>
      `https://accounts.google.com/o/oauth2/v2/auth?client_id=${encodeURIComponent(process.env.GOOGLE_ADS_CLIENT_ID ?? "")}&redirect_uri=${encodeURIComponent(r)}&response_type=code&access_type=offline&prompt=consent&scope=${encodeURIComponent("https://www.googleapis.com/auth/adwords")}`,
    envVars: ["GOOGLE_ADS_DEVELOPER_TOKEN", "GOOGLE_ADS_CLIENT_ID", "GOOGLE_ADS_CLIENT_SECRET"],
    notes: ["Needs an approved developer token; basic access is enough for a single account."],
  },
];

export function specFor(channel: ChannelId): ConnectSpec | undefined {
  return CONNECT_SPECS.find((s) => s.channel === channel);
}

/**
 * Whether this deployment can actually start an OAuth flow for a channel.
 *
 * Every `authorizeUrl` above interpolates `process.env.X ?? ""`, so with the
 * credentials unset the link is still a valid-looking URL — it just carries an
 * empty `client_id`, and the person clicking it lands on a LinkedIn (or Meta,
 * or Google) error page having been told this was the recommended option.
 * Screens should ask this before offering the button.
 *
 * Server-only: the values are secrets and never reach the browser, so a client
 * component takes the answer as a prop rather than checking for itself.
 */
export function oauthConfigured(channel: ChannelId): boolean {
  const spec = specFor(channel);
  if (!spec) return false;
  return spec.envVars.every((v) => Boolean(process.env[v]?.trim()));
}
