"use client";

import { OutLink } from "@/components/out-link";
import { clock as istClock, dayMonthYear } from "@/lib/when";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ChevronDown, ChevronRight, ExternalLink, Eye, Info, Loader2,
  MessageCircle, RefreshCw, ThumbsUp, Activity, BarChart3, 
  Linkedin, Globe2, Share2
} from "lucide-react";
import { Badge, Card, SectionTitle, fmt } from "@/components/ui";
import { isAbortError, useInterval, useUnmountSignal } from "@/hooks/use-interval";
import Link from "next/link";

type LinkedInPost = {
  id: string;
  text: string;
  publishedAt: string;
  visibility: string;
  metrics: {
    likes: number;
    comments: number;
    shares: number;
    /** null when LinkedIn did not report it — show a dash, never a zero. */
    impressions: number | null;
  };
};

type LinkedInResponse = 
  | { ok: true; sample?: boolean; posts: LinkedInPost[]; handle: string; authorUrn: string; connectionId: string }
  | { ok: false; code?: string; error: string; handle?: string };

const POLL_MS = 60_000;

function clock(d: Date): string {
  return istClock(d, true);
}

function useVisible() {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const on = () => setVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, []);
  return visible;
}

export function LinkedInStudio({
  brandId,
  oauthAvailable = false,
}: {
  brandId: string;
  /**
   * True when this deployment holds LinkedIn OAuth credentials. Computed on the
   * server — the client cannot read the secrets — and false here means the
   * "authorize" route cannot work, so offering it would send someone to an
   * error page with an empty client_id.
   */
  oauthAvailable?: boolean;
}) {
  const [data, setData] = useState<LinkedInResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [showConfig, setShowConfig] = useState(false);
  const [tokenInput, setTokenInput] = useState("");
  const [urnInput, setUrnInput] = useState("");
  const [savingConfig, setSavingConfig] = useState(false);
  const [configMsg, setConfigMsg] = useState<{ text: string; success: boolean } | null>(null);

  const visible = useVisible();
  const inflight = useRef(false);

  const signal = useUnmountSignal();

  const load = useCallback(() => {
    if (inflight.current) return true;
    inflight.current = true;
    setRefreshing(true);
    let failed = false;
    return fetch(`/api/channels/linkedin/posts?brandId=${encodeURIComponent(brandId)}`, { cache: "no-store", signal: signal() })
      .then((r) => r.json() as Promise<LinkedInResponse>)
      .then((r) => {
        setData(r);
        if (r.ok) {
          setError(null);
          setLastUpdated(new Date());
        } else {
          failed = true;
          setError(r.error);
        }
      })
      .catch((e) => {
        failed = true;
        if (!isAbortError(e)) setError(e instanceof Error ? e.message : String(e));
      })
      .finally(() => {
        setLoading(false);
        setRefreshing(false);
        inflight.current = false;
      })
      .then(() => !failed);
  }, [brandId, signal]);

  useInterval(load, visible ? POLL_MS : null);

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tokenInput.trim() && !urnInput.trim()) return;
    setSavingConfig(true);
    setConfigMsg(null);
    try {
      const res = await fetch(`/api/channels/linkedin/posts?brandId=${encodeURIComponent(brandId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          accessToken: tokenInput.trim() || undefined,
          authorUrn: urnInput.trim() || undefined,
        }),
      });
      const resJson = await res.json();
      if (resJson.ok) {
        setConfigMsg({ text: "Credentials saved! Refreshing posts...", success: true });
        setTokenInput("");
        setUrnInput("");
        setTimeout(() => {
          setShowConfig(false);
          setConfigMsg(null);
          void load();
        }, 1500);
      } else {
        setConfigMsg({ text: resJson.error || "Failed to save credentials", success: false });
      }
    } catch (err) {
      setConfigMsg({ text: err instanceof Error ? err.message : "Error saving", success: false });
    } finally {
      setSavingConfig(false);
    }
  };

  const isNoToken = data && !data.ok && (data.code === "no_token" || data.code === "no_urn");

  if (isNoToken) {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-ink-800 bg-ink-900/60 px-5 py-4 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#0077b5] text-white shadow-md">
              <Linkedin size={22} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-[16px] font-bold text-mist-100">{data.handle || "LinkedIn Account"}</h2>
                <Badge tone="warn">Not connected</Badge>
              </div>
              <p className="text-[13px] text-mist-400">Posts and results</p>
            </div>
          </div>
        </div>

        <Card>
          <SectionTitle title="Connect LinkedIn" hint="Shows your real posts and how they did" />
          <div className="rounded-xl border border-sky-500/20 bg-sky-500/[0.04] p-5 text-[14px] leading-relaxed text-mist-300 shadow-sm mt-4">
            <div className="flex items-start gap-4">
              <Info size={20} className="mt-0.5 shrink-0 text-brand-400" />
              <div className="space-y-3 max-w-2xl">
                <h3 className="text-[16px] font-semibold text-mist-100">Connect LinkedIn to see posts and results</h3>
                <p>
                  Once your company page is connected, its posts, likes, comments and reach appear here.
                </p>
                <div className="rounded-lg bg-ink-900/60 p-3 border border-ink-800">
                  <p className="font-medium text-mist-200 mb-1">Company Pages vs Personal Profiles</p>
                  <p className="text-[13px] text-mist-400">
                    LinkedIn only shares results for a <strong>company page</strong> that you manage, not for a personal profile.
                  </p>
                </div>

                {oauthAvailable ? (
                  <div className="pt-3">
                    <p className="font-semibold text-mist-200 mb-2">Option 1: Sign in with LinkedIn</p>
                    <Link href="/connections" className="inline-flex items-center justify-center rounded-lg bg-sky-600 px-4 py-2 text-[14px] font-semibold text-white hover:bg-sky-500 transition-colors shadow-sm">
                      Open Connections
                    </Link>
                  </div>
                ) : (
                  <div className="pt-3">
                    <p className="font-semibold text-mist-200 mb-1">Sign-in is not available yet</p>
                    <p className="text-[13px] text-mist-400">
                      Signing in to LinkedIn from here has not been switched on yet. Ask your administrator, who can also use the form below.
                    </p>
                  </div>
                )}

                <div className="pt-4 border-t border-ink-800/80">
                  <p className="font-semibold text-mist-200 mb-1">{oauthAvailable ? "Option 2: " : ""}For administrators: enter the page details</p>
                  <p className="text-[13px] text-mist-400 mb-3">Use the access code and page ID that LinkedIn gave you.</p>
                  
                  <form onSubmit={handleSaveConfig} className="space-y-3 max-w-lg">
                    <div>
                      <label className="block text-[12px]  text-mist-400 font-medium mb-1">
                        LinkedIn access code
                      </label>
                      <input
                        type="password"
                        placeholder="Paste the access code"
                        value={tokenInput}
                        onChange={(e) => setTokenInput(e.target.value)}
                        className="w-full rounded-lg border border-ink-700 bg-ink-900 px-3 py-1.5 text-[13px] text-mist-100 placeholder:text-mist-600 outline-none focus:border-sky-500 transition-colors"
                      />
                    </div>
                    <div>
                      <label className="block text-[12px]  text-mist-400 font-medium mb-1">
                        LinkedIn page ID (looks like urn:li:organization:12345678)
                      </label>
                      <input
                        type="text"
                        placeholder="urn:li:organization:..."
                        value={urnInput}
                        onChange={(e) => setUrnInput(e.target.value)}
                        className="w-full rounded-lg border border-ink-700 bg-ink-900 px-3 py-1.5 text-[13px] text-mist-100 placeholder:text-mist-600 outline-none focus:border-sky-500 transition-colors"
                      />
                    </div>
                    {configMsg && (
                      <p className={`text-[13px] ${configMsg.success ? "text-good-400" : "text-bad-400"}`}>
                        {configMsg.text}
                      </p>
                    )}
                    <button
                      type="submit"
                      disabled={savingConfig || (!tokenInput.trim() && !urnInput.trim())}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-ink-700 bg-ink-800 px-4 py-1.5 text-[13px] font-semibold text-mist-100 hover:bg-ink-700 disabled:opacity-50 transition-colors"
                    >
                      {savingConfig ? <Loader2 size={12} className="animate-spin" /> : null}
                      {savingConfig ? "Saving..." : "Save & Sync"}
                    </button>
                  </form>
                </div>
              </div>
            </div>
          </div>
        </Card>
      </div>
    );
  }

  const posts = data?.ok ? data.posts : [];
  const totals = posts.reduce((acc, p) => ({
    likes: acc.likes + p.metrics.likes,
    comments: acc.comments + p.metrics.comments,
    shares: acc.shares + p.metrics.shares,
    impressions: p.metrics.impressions === null ? acc.impressions : (acc.impressions ?? 0) + p.metrics.impressions,
  }), { likes: 0, comments: 0, shares: 0, impressions: null as number | null });

  return (
    <div className="space-y-6">
      {/* Studio Header (Status & Live Beacon) */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-ink-800 bg-ink-900/60 px-5 py-4 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#0077b5] text-white shadow-md">
            <Linkedin size={22} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-[16px] font-bold text-mist-100">{data?.ok ? data.handle || "LinkedIn Account" : "LinkedIn Account"}</h2>
              <Badge tone={data?.ok && data.sample ? "neutral" : "good"}>{data?.ok && data.sample ? "Sample data" : "Live"}</Badge>
            </div>
            <p className="text-[13px] text-mist-400">Real-time engagement metrics</p>
          </div>
        </div>

        <div className="flex flex-col items-end gap-1.5 sm:flex-row sm:items-center sm:gap-4">
          {lastUpdated && (
            <div className="flex items-center gap-1.5 text-[12px] text-good-400 font-medium">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
              </span>
              Updated {clock(lastUpdated)}
            </div>
          )}
          <button
            onClick={() => void load()}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 rounded-lg border border-ink-700 bg-ink-800 px-3 py-1.5 text-[12px] font-semibold text-mist-200 transition-colors hover:bg-ink-700 disabled:opacity-50"
          >
            <RefreshCw size={12} className={refreshing ? "animate-spin" : ""} />
            {refreshing ? "Refreshing…" : "Refresh"}
          </button>
        </div>
      </div>

      {/* Posts List */}
      <Card>
        <SectionTitle
          title="Published posts"
          hint={data?.ok ? `${posts.length} recent posts` : "Recent posts"}
        />

        {loading && !data ? (
          <TableSkeleton />
        ) : error && !data ? (
          <p className="rounded-lg bg-bad-500/10 px-3 py-2 text-[13px] text-bad-400">{error}</p>
        ) : !data?.ok || posts.length === 0 ? (
          <div className="py-10 text-center">
            <Linkedin size={28} className="mx-auto text-mist-500" />
            <p className="mt-2 text-[14px] text-mist-300">No posts found</p>
            <p className="text-[13px] text-mist-500">Your recent LinkedIn posts will appear here.</p>
          </div>
        ) : (
          <>
            {error && <p className="mb-3 rounded-lg bg-warn-500/10 px-3 py-1.5 text-[12px] text-warn-400">Last refresh failed ({error}); showing the previous snapshot.</p>}
            <div className="overflow-x-auto">
              <table className="w-full min-w-[700px] text-[13px]">
                <thead>
                  <tr className="border-b border-ink-800 text-left text-[12px]  text-mist-400">
                    <th className="py-2.5 font-medium">Post</th>
                    <th className="py-2.5 font-medium">Visibility</th>
                    <th className="py-2.5 font-medium">Date</th>
                    <th className="py-2.5 text-right font-medium">Impressions</th>
                    <th className="py-2.5 text-right font-medium">Likes</th>
                    <th className="py-2.5 text-right font-medium">Comments</th>
                    <th className="py-2.5 text-right font-medium">Shares</th>
                    <th className="py-2.5 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {posts.map((p) => {
                    const isExpanded = open === p.id;
                    const permalink = `https://www.linkedin.com/feed/update/${p.id}/`;
                    return (
                      <tr key={p.id} className="group border-b border-ink-800/50 hover:bg-ink-900/40">
                        <td className="py-3 pr-4">
                          <div className="flex max-w-[320px] items-center gap-2">
                            <div className="min-w-0 flex-1">
                              <span className="block truncate font-medium text-mist-100">{p.text || "(No caption)"}</span>
                              <span className="text-[12px] text-mist-500 mt-0.5 block truncate">ID: {p.id.split(':').pop()}</span>
                            </div>
                          </div>
                        </td>
                        <td className="py-3">
                          <span className="inline-flex items-center gap-1 rounded-lg bg-good-500/10 border border-good-500/25 px-2 py-0.5 text-[12px] font-semibold text-good-400">
                            <Globe2 size={10} /> {p.visibility}
                          </span>
                        </td>
                        <td className="py-3 text-mist-400 text-[13px]">
                          {dayMonthYear(p.publishedAt)}
                        </td>
                        <td className="tnum py-3 text-right font-semibold text-mist-100">{p.metrics.impressions === null ? <span className="text-mist-500" title="LinkedIn does not report impressions on this endpoint">—</span> : fmt.n(p.metrics.impressions)}</td>
                        <td className="tnum py-3 text-right text-good-400 font-semibold">{fmt.n(p.metrics.likes)}</td>
                        <td className="tnum py-3 text-right text-warn-400 font-semibold">{fmt.n(p.metrics.comments)}</td>
                        <td className="tnum py-3 text-right text-brand-400 font-semibold">{fmt.n(p.metrics.shares)}</td>
                        <td className="py-3 text-right">
                          <OutLink
                            href={data?.ok && data.sample ? undefined : permalink}
                            className="inline-flex h-7 w-7 items-center justify-center rounded border border-ink-700 bg-ink-800 text-mist-300 hover:bg-ink-700 hover:text-mist-100 transition-colors"
                            title="View on LinkedIn"
                          >
                            <ExternalLink size={13} />
                          </OutLink>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Channel totals */}
            <div className="mt-4 border-t border-ink-800 pt-4">
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                <p className="text-[12px] font-semibold  text-mist-400">Channel totals</p>
              </div>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-5">
                <div className="rounded-lg border border-ink-800/80 bg-ink-900/50 px-3 py-2.5">
                  <div className="flex items-center gap-1.5 text-[12px]  text-mist-400">
                    <Activity size={11} className="text-mist-300" /> Total posts
                  </div>
                  <div className="tnum mt-1 text-[16px] font-bold text-mist-100">{fmt.full(posts.length)}</div>
                </div>
                <div className="rounded-lg border border-ink-800/80 bg-ink-900/50 px-3 py-2.5">
                  <div className="flex items-center gap-1.5 text-[12px]  text-mist-400">
                    <Eye size={11} className="text-brand-400" /> Total impressions
                  </div>
                  <div className="tnum mt-1 text-[16px] font-bold text-mist-100">{totals.impressions === null ? <span className="text-mist-500">not reported</span> : fmt.full(totals.impressions)}</div>
                </div>
                <div className="rounded-lg border border-ink-800/80 bg-ink-900/50 px-3 py-2.5">
                  <div className="flex items-center gap-1.5 text-[12px]  text-mist-400">
                    <ThumbsUp size={11} className="text-good-400" /> Total likes
                  </div>
                  <div className="tnum mt-1 text-[16px] font-bold text-mist-100">{fmt.full(totals.likes)}</div>
                </div>
                <div className="rounded-lg border border-ink-800/80 bg-ink-900/50 px-3 py-2.5">
                  <div className="flex items-center gap-1.5 text-[12px]  text-mist-400">
                    <MessageCircle size={11} className="text-warn-400" /> Total comments
                  </div>
                  <div className="tnum mt-1 text-[16px] font-bold text-mist-100">{fmt.full(totals.comments)}</div>
                </div>
                <div className="rounded-lg border border-ink-800/80 bg-ink-900/50 px-3 py-2.5">
                  <div className="flex items-center gap-1.5 text-[12px]  text-mist-400">
                    <Share2 size={11} className="text-brand-400" /> Total shares
                  </div>
                  <div className="tnum mt-1 text-[16px] font-bold text-mist-100">{fmt.full(totals.shares)}</div>
                </div>
              </div>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}

function TableSkeleton() {
  return (
    <div className="space-y-2 py-2">
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} className="flex items-center gap-3 border-b border-ink-800/50 py-3">
          <span className="h-11 w-20 rounded-lg bg-ink-900 animate-pulse" />
          <span className="h-3.5 flex-1 max-w-[280px] rounded bg-ink-800 animate-pulse" />
          <span className="ml-auto h-3.5 w-12 rounded bg-ink-800 animate-pulse" />
          <span className="h-3.5 w-12 rounded bg-ink-800 animate-pulse" />
        </div>
      ))}
    </div>
  );
}
