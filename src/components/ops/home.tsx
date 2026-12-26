"use client";

import Link from "next/link";
import {
  ArrowRight,
  Building2,
  GitBranch,
  LogOut,
  MessageSquare,
  PhoneCall,
  ShieldCheck,
  Sparkles,
  Users,
  Wallet,
} from "lucide-react";
import { browserClient } from "@/lib/supabase/client";
import { Badge, Card } from "../ui";

/**
 * Landing page after sign-in.
 *
 * Destinations are chosen by *permission*, never by role name. A custom role an
 * admin invents later automatically gets the right doors without a code change.
 */
const DESTINATIONS: Array<{
  href: string;
  label: string;
  description: string;
  icon: typeof Users;
  needs: string;
}> = [
  {
    href: "/ops/admin",
    label: "Control Centre",
    description: "Your team, what each role can open, and response times",
    icon: ShieldCheck,
    needs: "analytics.view",
  },
  {
    href: "/ops/sales",
    label: "Sales Workspace",
    description: "Your open enquiries, calls, chats and follow-ups",
    icon: Users,
    needs: "sales.read",
  },
  {
    href: "/crm/pipeline",
    label: "Deal Pipeline",
    description: "Every deal by stage, from first visit to token paid",
    icon: GitBranch,
    needs: "sales.read",
  },
  {
    href: "/voice",
    label: "Voice agent",
    description: "Call a list of buyers and read what each one said",
    icon: PhoneCall,
    needs: "customers.read",
  },
  {
    href: "/ops/loans",
    label: "Loan Cases",
    description: "Documents, eligibility and bank submissions",
    icon: Wallet,
    needs: "loans.read",
  },
  {
    href: "/ops/messages",
    label: "Team Messages",
    description: "Talk to colleagues and hand work over",
    icon: MessageSquare,
    needs: "customers.read",
  },
];

export function OpsHome({
  session,
  diagnostics,
}: {
  /** Only on an install run by whoever maintains this app. */
  diagnostics: boolean;
  session: { name: string; roles: string[]; permissions: string[] };
}) {
  const allowed = new Set(session.permissions);

  async function signOut() {
    try {
      await browserClient().auth.signOut();
    } catch {
      /* fall through to server call */
    }
    // If this rejects the navigation below must still run: the local Supabase
    // session is already gone, so staying put would leave the operator looking
    // at a signed-in page that no longer works, with Sign out apparently dead.
    try {
      await fetch("/api/ops/session", { method: "DELETE" });
    } catch {
      /* the redirect re-runs the server-side session check anyway */
    }
    window.location.href = "/ops";
  }

  const visible = DESTINATIONS.filter((d) => allowed.has(d.needs));

  return (
    <div className="mx-auto max-w-4xl p-4 sm:p-6 lg:p-8 space-y-8">
      {/* Hero Header Banner */}
      <div className="liquid-glass-card relative overflow-hidden p-6 sm:p-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-5">
          <div className="flex items-start gap-4">
            <div className="relative grid h-13 w-13 shrink-0 place-items-center rounded-lg border border-ink-700 bg-ink-800 text-brand-300">
              <Building2 size={26} />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-mist-100">
                  Welcome, {session.name}
                </h1>
                {session.roles.map((r) => (
                  <Badge key={r} tone="neutral">
                    {r.replace(/_/g, " ")}
                  </Badge>
                ))}
              </div>
              <p className="mt-1 text-[14px] text-mist-400">Pick up where you left off.</p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2.5 whitespace-nowrap">
            {/* /setup is an operator surface and 404s without this permission.
                Showing the button to everyone else offers a door that opens
                onto nothing. */}
            {diagnostics && allowed.has("workflows.manage") && (
              <Link
                href="/setup"
                className="liquid-glass-button px-4 py-2 text-[13px] font-medium text-mist-200 hover:text-mist-100"
              >
                <Sparkles size={13} className="text-brand-400 mr-1.5" />
                Diagnostics
              </Link>
            )}
            <button
              onClick={signOut}
              className="liquid-glass-button px-4 py-2 text-[13px] font-medium text-mist-300 hover:text-bad-400 hover:border-bad-500/30"
            >
              <LogOut size={13} className="mr-1.5" />
              Sign out
            </button>
          </div>
        </div>
      </div>

      {/* Grid of Workspaces */}
      <div>
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-[16px] font-bold tracking-tight">Your workspaces</h2>
          </div>
          <span className="text-[13px] font-medium text-mist-500">
            {visible.length} workspace{visible.length === 1 ? "" : "s"}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {visible.map((d) => {
            const Icon = d.icon;
            return (
              <Link key={d.href} href={d.href} className="group">
                <div className="liquid-glass-card liquid-glass-interactive p-6 flex flex-col justify-between h-full">
                  <div>
                    <div className="flex items-center justify-between gap-3 mb-3.5">
                      <div
                        className="grid h-10 w-10 place-items-center rounded-lg border border-ink-700 bg-ink-800 text-brand-300"
                      >
                        <Icon size={20} />
                      </div>
                    </div>
                    <h3 className="text-[16px] font-bold text-mist-100 group-hover:text-brand-300 transition-colors">
                      {d.label}
                    </h3>
                    <p className="mt-1.5 text-[14px] leading-relaxed text-mist-400">
                      {d.description}
                    </p>
                  </div>
                  <div className="mt-5 pt-3.5 border-t border-ink-800/50 flex items-center justify-between text-[13px] font-semibold text-mist-400 group-hover:text-mist-100 transition-colors">
                    <span>Open</span>
                    <ArrowRight
                      size={14}
                      className="group-hover:translate-x-1.5 transition-transform duration-150 text-brand-400"
                    />
                  </div>
                </div>
              </Link>
            );
          })}
        </div>

        {!visible.length && (
          <Card>
            <p className="text-[14px] leading-relaxed text-mist-300">
              Your account has no role assigned yet. Ask an administrator to assign a role from the Control Centre Team tab.
            </p>
          </Card>
        )}
      </div>
    </div>
  );
}
