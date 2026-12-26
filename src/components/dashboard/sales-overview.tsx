import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { Badge, Card, SectionTitle, Stat, fmt } from "@/components/ui";
import { TrendArea, VIZ } from "@/components/charts";
import { analyticsWindow, delta, leadTrend, snapshot, unassignedHotLeads } from "@/lib/osf/analytics";
import { humanise, listFollowUps } from "@/lib/osf/crm";
import { VISIT_STATUS_LABELS, formatDateTimeIst, formatDay, listSiteVisits, splitVisits } from "@/lib/osf/sales";
import { gatedLoad } from "@/lib/osf/queries";
import { timeAgo } from "@/components/osf/ui";

/**
 * The sales half of the dashboard: what came in, and who needs a call today.
 *
 * Reads the same records as the Leads, Site visits and Follow-ups screens, so a
 * number here always matches the page it links to. Rendered inside Suspense:
 * a slow customer database delays this block, never the whole dashboard.
 */

const LEADS = "/inbox/whatsapp/crm/leads";
const VISITS = "/inbox/whatsapp/sales/site-visits";
const FOLLOW_UPS = "/inbox/whatsapp/crm/follow-ups";

function More({ href, children }: { href: string; children: string }) {
  return (
    <Link href={href} className="flex shrink-0 items-center gap-1 text-[13px] text-mist-400 hover:text-mist-100">
      {children} <ArrowUpRight size={13} aria-hidden />
    </Link>
  );
}

function Quiet({ children }: { children: string }) {
  return <p className="py-6 text-center text-[14px] text-mist-400">{children}</p>;
}

export async function SalesOverview({ days }: { days: number }) {
  const w = analyticsWindow(days);
  const loaded = await gatedLoad({ table: "villa_daily_leads", migration: "001_schema.sql" }, () =>
    Promise.all([snapshot(w), leadTrend(w), unassignedHotLeads(5), listSiteVisits(200), listFollowUps(undefined, 200)] as const),
  );

  if (!loaded.ok) {
    return (
      <Card>
        <SectionTitle title="Sales" />
        <p className="text-[14px] leading-relaxed text-mist-300">
          Customer records could not be reached, so no sales numbers are shown. Refresh in a minute; if it stays like
          this, tell your administrator.
        </p>
      </Card>
    );
  }

  const [snap, trend, hot, visits, followUps] = loaded.data;
  const prev = trend.previous;
  const now = Date.now();
  const change = (current: number, before: number | undefined) =>
    before === undefined ? undefined : delta(current, before) ?? undefined;

  // A request with no date still needs someone to call, so it stays in the list.
  const nextVisits = splitVisits(visits)
    .upcoming.filter((v) => !v.scheduled_at || Date.parse(v.scheduled_at) >= now - 3_600_000)
    .slice(0, 5);

  const endOfDay = Date.parse(`${new Date(now + 5.5 * 3_600_000).toISOString().slice(0, 10)}T23:59:59+05:30`);
  const due = followUps.filter((f) => f.status === "pending" && Date.parse(f.scheduled_at) <= endOfDay);

  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat label="New leads" value={fmt.full(snap.leads)} delta={change(trend.current.leads, prev?.leads)} sub={`${fmt.full(snap.qualified)} qualified`} />
        <Stat label="Hot leads" value={fmt.full(snap.hot)} delta={change(trend.current.hot, prev?.hot)} sub={hot.length ? `${hot.length}${hot.length === 5 ? "+" : ""} without an owner` : "All have an owner"} />
        <Stat label="Site visits" value={fmt.full(snap.siteVisits)} sub={`${fmt.full(snap.siteVisitsCompleted)} completed`} />
        <Stat label="Bookings" value={fmt.full(snap.bookings)} sub={snap.leads ? `${fmt.pct((snap.bookings / snap.leads) * 100)} of new leads` : "No leads yet"} />
        <div className="col-span-2 lg:col-span-1">
          <Stat label="Booked value" value={fmt.moneyCompact(snap.revenueInr)} sub={snap.bookings ? `${fmt.moneyCompact(snap.revenueInr / snap.bookings)} average` : "No bookings yet"} />
        </div>
      </div>

      <div className="grid gap-5 xl:grid-cols-3">
        <Card>
          <SectionTitle title="Call these first" hint="Hot leads nobody owns yet" action={<More href={`${LEADS}?temp=hot`}>Hot leads</More>} />
          {hot.length === 0 ? (
            <Quiet>Every hot lead has an owner.</Quiet>
          ) : (
            <ul className="-my-1 divide-y divide-ink-700">
              {hot.map((l) => (
                <li key={l.id}>
                  <Link href={`${LEADS}/${l.id}`} className="flex items-center gap-3 py-2.5 hover:text-mist-100">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] font-medium text-mist-100">{l.name ?? l.phone}</span>
                      <span className="block truncate text-[13px] text-mist-400">
                        {l.budget_max_inr ? `Up to ${fmt.moneyCompact(l.budget_max_inr)}, ` : ""}last spoke {timeAgo(l.last_contact_at)}
                      </span>
                    </span>
                    <span className="tnum text-[14px] font-semibold text-mist-100" title="Lead score out of 100">{l.lead_score}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <SectionTitle title="Next site visits" hint="Soonest first" action={<More href={VISITS}>All visits</More>} />
          {nextVisits.length === 0 ? (
            <Quiet>No visits booked.</Quiet>
          ) : (
            <ul className="-my-1 divide-y divide-ink-700">
              {nextVisits.map((v) => (
                <li key={v.id} className="flex items-center gap-3 py-2.5">
                  <span className="min-w-0 flex-1">
                    <Link href={`${LEADS}/${v.lead_id}`} className="block truncate text-[14px] font-medium text-mist-100 hover:underline">
                      {v.villa_leads?.name ?? v.villa_leads?.phone ?? "Customer"}
                    </Link>
                    <span className="block truncate text-[13px] text-mist-400">
                      {v.scheduled_at ? formatDateTimeIst(v.scheduled_at) : v.preferred_date ? `Asked for ${formatDay(v.preferred_date)}` : "Needs a date"}
                    </span>
                  </span>
                  <Badge tone={v.status === "confirmed" ? "good" : v.status === "requested" ? "warn" : "neutral"}>{VISIT_STATUS_LABELS[v.status]}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <SectionTitle title="Follow-ups due today" hint={due.length ? `${due.length} to do, overdue first` : undefined} action={<More href={FOLLOW_UPS}>All follow-ups</More>} />
          {due.length === 0 ? (
            <Quiet>Nothing due today.</Quiet>
          ) : (
            <ul className="-my-1 divide-y divide-ink-700">
              {due.slice(0, 5).map((f) => {
                const late = Date.parse(f.scheduled_at) < now;
                return (
                  <li key={f.id} className="flex items-center gap-3 py-2.5">
                    <span className="min-w-0 flex-1">
                      <Link href={`${LEADS}/${f.lead_id}`} className="block truncate text-[14px] font-medium text-mist-100 hover:underline">
                        {f.lead?.name ?? f.lead?.phone ?? "Customer"}
                      </Link>
                      <span className="block truncate text-[13px] text-mist-400">{f.message ?? humanise(f.channel)}</span>
                    </span>
                    <Badge tone={late ? "bad" : "neutral"}>{late ? "Overdue" : "Today"}</Badge>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>

      <Card>
        <SectionTitle title="Leads per day" hint={`Last ${days} days`} action={<More href={LEADS}>All leads</More>} />
        {trend.current.leads === 0 ? (
          <Quiet>No leads in this period.</Quiet>
        ) : (
          <TrendArea
            height={200}
            data={trend.points.map((p, i) => ({ date: new Date(Date.parse(`${w.startDay}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10), leads: p.leads, hot: p.hot }))}
            series={[
              { key: "leads", name: "Leads", color: VIZ[0] },
              { key: "hot", name: "Hot", color: VIZ[3] },
            ]}
          />
        )}
      </Card>
    </>
  );
}

export function SalesOverviewSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading sales" className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {[0, 1, 2, 3, 4].map((i) => <div key={i} className="card h-[106px] animate-pulse" />)}
      </div>
      <div className="grid gap-5 xl:grid-cols-3">
        {[0, 1, 2].map((i) => <div key={i} className="card h-[300px] animate-pulse" />)}
      </div>
    </div>
  );
}
