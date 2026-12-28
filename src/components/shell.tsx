"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import {
  Activity, BarChart3, CalendarCheck, CalendarDays, Film, Gauge, Inbox, KanbanSquare, Lightbulb, MapPin,
  Megaphone, PlugZap, Sparkles, Star, FileText, Settings,
  Users, GitBranch, Contact, UserCheck, ListTodo, BellRing, Building2, PenSquare, Wallet, ShieldCheck, MessageSquare,
  PhoneCall, Menu, X,
  Instagram, Facebook, Linkedin, Youtube, Workflow,
} from "lucide-react";
import clsx from "clsx";
import { PRODUCT_NAME } from "@/lib/product";
import { ThemeSwitch } from "./theme-switch";
import { ProductMark } from "./brand/product-mark";
import type { Brand } from "@/lib/types";
import { VisitRequestsBell } from "./visit-requests-bell";
import { requiredPermissionFor } from "@/lib/auth/page-access";
import { TAB_CATALOGUE } from "@/lib/access/tab-catalogue";

interface NavItem {
  href: string;
  label: string;
  icon: typeof Users;
  badgeKey?: "suggestions" | "inbox" | "reviews";
}
interface NavSection {
  group: string;
  items: NavItem[];
}

const ICONS: Record<string, NavItem["icon"]> = {
  "/dashboard": Gauge,
  "/insights": Sparkles,
  "/analytics": BarChart3,
  "/channels/instagram": Instagram,
  "/channels/facebook": Facebook,
  "/channels/linkedin": Linkedin,
  "/channels/youtube": Youtube,
  "/showcase": Building2,
  "/compose": PenSquare,
  "/publish-v2": Sparkles,
  "/board": KanbanSquare,
  "/calendar": CalendarDays,
  "/ideas": Lightbulb,
  "/inbox/whatsapp/crm/leads": Users,
  "/inbox/whatsapp/crm/pipeline": GitBranch,
  "/inbox/whatsapp/crm/contacts": Contact,
  "/inbox/whatsapp/crm/customers": UserCheck,
  "/inbox/whatsapp/sales/site-visits": CalendarCheck,
  "/inbox/whatsapp/crm/follow-ups": BellRing,
  "/voice": PhoneCall,
  "/inbox/whatsapp/communication/whatsapp": Inbox,
  "/ads": Megaphone,
  "/engagement": Inbox,
  "/reviews": Star,
  "/local": MapPin,
  "/ops/messages": MessageSquare,
  "/ops/sales": Users,
  "/ops/loans": Wallet,
  "/ops/admin": ShieldCheck,
  "/reports": FileText,
  "/settings": Settings,
};

/**
 * The navigation is the catalogue plus icons, rather than a second copy of it.
 *
 * The control centre renders the same catalogue as the switches that grant
 * access to these screens. Keeping two lists meant a tab could exist in the
 * sidebar with no switch behind it, or a switch for a tab nobody could see.
 */
const NAV: NavSection[] = TAB_CATALOGUE.map((section) => ({
  group: section.group,
  items: section.items.map((item) => ({ ...item, icon: ICONS[item.href] ?? Gauge })),
}));

/**
 * Navigation is filtered by permission, using the same map the page guard uses.
 * Showing a link that leads to a locked door is a worse experience than not
 * showing it, and it leaks what exists.
 */
export function Sidebar({
  counts,
  permissions = [],
  sessionInfo,
}: {
  counts: Record<string, number>;
  permissions?: string[];
  sessionInfo?: { name: string; email: string; role?: string };
}) {
  const allowed = new Set(permissions);
  const visible = NAV.map((section) => ({
    ...section,
    items: section.items.filter((item) => {
      const required = requiredPermissionFor(item.href);
      if (required === "allow") return true;
      if (required === null) return false;
      return allowed.has(required);
    }),
  })).filter((section) => section.items.length > 0);

  const pathname = usePathname();
  const params = useSearchParams();
  const qs = params.get("brand") ? `?brand=${params.get("brand")}` : "";

  /**
   * Below `lg` the sidebar is an off-canvas drawer.
   *
   * It used to be a permanent 240px column in a flex row at every width, so on
   * a 375px phone the whole application had 135px to render into. Nothing was
   * usable; the dashboard was effectively desktop-only.
   */
  const [open, setOpen] = useState(false);

  // Opening a link must reveal the page it opened, not leave the drawer over it.
  useEffect(() => {
    setOpen(false);
  }, [pathname, params]);

  // Escape closes it, and the page behind must not scroll under the drawer.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [open]);

  return (
    <>
      {/* The opener. Fixed so it is reachable from anywhere on a long page, and
          gone entirely at lg where the real sidebar is always on screen. */}
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Open navigation"
        aria-expanded={open}
        className="fixed left-3 top-3 z-50 grid h-10 w-10 place-items-center rounded-xl border border-ink-700/80 bg-ink-900/80 text-mist-200 backdrop-blur-xl transition hover:bg-ink-800 lg:hidden"
      >
        <Menu size={18} strokeWidth={1.75} aria-hidden />
      </button>

      {open && (
        <div
          className="fixed inset-0 z-40 bg-ink-950/70 backdrop-blur-sm lg:hidden"
          onClick={() => setOpen(false)}
          aria-hidden
        />
      )}

    <aside
      className={clsx(
        "z-50 flex h-screen w-[260px] shrink-0 flex-col border-r border-ink-800/80 bg-ink-950 transition-transform duration-200",
        "fixed inset-y-0 left-0",
        open ? "translate-x-0" : "-translate-x-full",
        // At lg it stops being a drawer and goes back to being a column.
        "lg:sticky lg:top-0 lg:w-[240px] lg:translate-x-0 ",
      )}
    >
      <button
        type="button"
        onClick={() => setOpen(false)}
        aria-label="Close navigation"
        className="absolute right-2 top-2 grid h-8 w-8 place-items-center rounded-lg text-mist-400 transition hover:bg-ink-800 hover:text-mist-100 lg:hidden"
      >
        <X size={16} strokeWidth={1.75} aria-hidden />
      </button>
      <div className="flex items-center gap-3 px-5 py-5 border-b border-ink-800/40">
        <div className="relative grid h-9 w-9 shrink-0 place-items-center rounded-[9px] bg-ink-800 text-brand-400">
          <ProductMark size={22} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="text-[16px] font-semibold tracking-tight text-mist-100">{PRODUCT_NAME}</span>
          </div>
          <div className="truncate text-[12px] text-mist-400">Villas · Sales · Marketing</div>
        </div>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4">
        {visible.map((section) => (
          <div key={section.group} className="mb-5">
            <div className="px-2.5 pb-1.5 text-[12px] font-semibold  text-mist-400">
              {section.group}
            </div>
            {section.items.map((item) => {
              const active = pathname === item.href;
              const count = "badgeKey" in item && item.badgeKey ? counts[item.badgeKey] : 0;
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={`${item.href}${qs}`}
                  /* The active page was signalled by colour alone, which a
                     screen reader cannot read out. */
                  aria-current={active ? "page" : undefined}
                  className={clsx(
                    "group relative mb-0.5 flex items-center gap-2.5 rounded-[9px] px-2.5 py-2 text-[14px] font-medium transition-colors",
                    active
                      ? "bg-ink-700 text-mist-100 border border-brand-500/75"
                      : "border border-transparent text-mist-400 hover:bg-ink-800/60 hover:text-mist-100",
                  )}
                >
                  <Icon
                    size={17}
                    strokeWidth={1.75}
                    className={clsx(
                                            active ? "text-brand-300" : "text-mist-400 group-hover:text-mist-200",
                    )}
                  />
                  <span className="flex-1 truncate">{item.label}</span>
                  {count > 0 && (
                    <span className="tnum rounded-lg border border-brand-500/30 bg-brand-500/20 px-1.5 py-0.5 text-[12px] font-semibold text-brand-300">
                      {count}
                    </span>
                  )}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>

      {sessionInfo && (
        <div className="mt-auto border-t border-ink-800/60 p-3">
          <div className="flex items-center gap-2.5 p-1.5">
            <div className="grid h-8 w-8 place-items-center rounded-full bg-ink-700 text-[13px] font-semibold uppercase text-mist-100">
              {sessionInfo.name ? sessionInfo.name.charAt(0) : "U"}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[14px] font-semibold text-mist-100">{sessionInfo.name}</div>
              <div className="truncate text-[12px] text-mist-400 capitalize">
                {sessionInfo.role ? sessionInfo.role.replace(/_/g, " ") : "Staff"}
              </div>
            </div>
            <ThemeSwitch className="grid h-9 w-9 shrink-0 place-items-center rounded-[9px] text-mist-400 transition-colors hover:bg-ink-800 hover:text-mist-100" />
          </div>
        </div>
      )}
    </aside>
    </>
  );
}

export function TopBar({
  brands,
  brandId,
  title,
  subtitle,
  right,
}: {
  brands: Brand[];
  brandId: string;
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const brand = brands.find((b) => b.id === brandId);

  function switchBrand(id: string) {
    const next = new URLSearchParams(params.toString());
    next.set("brand", id);
    router.push(`${pathname}?${next.toString()}`);
  }

  function setRange(days: string) {
    const next = new URLSearchParams(params.toString());
    next.set("range", days);
    router.push(`${pathname}?${next.toString()}`);
  }

  const range = params.get("range") ?? "30";

  return (
    <header className="phone-top sticky top-0 z-20 flex flex-wrap items-center gap-x-4 gap-y-3 border-b border-ink-800/70 bg-ink-950/90 px-4 sm:px-6 lg:px-7 py-3.5 backdrop-blur-md">
      <div className="min-w-0 basis-full pl-12 md:flex-1 md:basis-0 lg:pl-0">
        <h1 className="truncate text-[22px] font-semibold leading-tight tracking-tight text-mist-100">{title}</h1>
        {subtitle && <p className="truncate text-[13px] text-mist-400">{subtitle}</p>}
      </div>

      <div className={clsx("flex min-w-0 max-w-full items-center gap-2 sm:gap-3", right && "flex-wrap sm:flex-nowrap")}>
        {/* Was a "Live Infrastructure" badge linking to /setup — a status
            about the deployment, which is the vendor's concern, in the one
            place every screen shows. This is the client's concern: somebody
            asked to visit and is waiting on an answer. */}
        <VisitRequestsBell />
        {right}
        <div className="flex overflow-hidden rounded-[10px] border border-ink-700 bg-ink-850 p-0.5">
          {["7", "30", "90"].map((d) => (
            <button
              key={d}
              onClick={() => setRange(d)}
              className={clsx(
                "rounded-[7px] px-3 py-1.5 text-[13px] font-medium transition-colors",
                range === d
                  ? "bg-ink-700 text-mist-100 border border-brand-500/75"
                  : "border border-transparent text-mist-400 hover:text-mist-200",
              )}
            >
              {d}d
            </button>
          ))}
        </div>

        <div className="relative min-w-0">
          <select
            aria-label="Project"
            value={brandId}
            onChange={(e) => switchBrand(e.target.value)}
            className="w-full appearance-none truncate rounded-full border border-ink-700/80 bg-ink-900/70 py-1.5 pl-7 pr-7 text-[13px] font-medium text-mist-100 outline-none hover:border-ink-600 backdrop-blur-xl cursor-pointer transition-all shadow-sm"
          >
            {brands.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
          <span
            className="pointer-events-none absolute left-2.5 top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-full ring-2 ring-ink-950"
            style={{ background: brand?.color }}
          />
        </div>
      </div>
    </header>
  );
}

