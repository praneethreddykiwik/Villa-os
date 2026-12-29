import Link from "next/link";
import { Stat, fmt } from "@/components/ui";

export interface SalesFigures {
  leads: number;
  qualified: number;
  hot: number;
  siteVisits: number;
  siteVisitsCompleted: number;
  bookings: number;
  revenueInr: number;
}

/**
 * What was sold, and where the others stopped.
 *
 * Bars are drawn against the largest step rather than the first: visits and
 * bookings can belong to leads from an earlier month, so a later step may be
 * the bigger one, and a bar must not run past its track.
 */
export function SalesHeadline({
  figures: f, days, leadsChange, hotChange, hotSub, dueToday, dueLate, links,
}: {
  figures: SalesFigures;
  days: number;
  leadsChange?: number;
  hotChange?: number;
  hotSub: string;
  dueToday: number;
  dueLate: number;
  links: { leads: string; visits: string };
}) {
  const steps = [
    { label: "New leads", value: f.leads, href: links.leads },
    { label: "Qualified", value: f.qualified, href: links.leads },
    { label: "Site visits", value: f.siteVisits, href: links.visits },
    { label: "Bookings", value: f.bookings, href: links.leads },
  ];
  const most = Math.max(1, ...steps.map((s) => s.value));

  return (
    <div className="grid gap-4 xl:grid-cols-12">
      <section className="night night-panel p-5 sm:p-6 xl:col-span-7" aria-label={`Sales, last ${days} days`}>
        <div className="grid gap-6 sm:grid-cols-[minmax(0,0.85fr)_minmax(0,1fr)] sm:gap-8">
          <div className="flex flex-col justify-between gap-5">
            <div>
              <h2 className="text-[14px] font-medium text-mist-300">Booked in the last {days} days</h2>
              <p className="tnum mt-3 text-[40px] font-semibold leading-none tracking-[-0.04em] text-brand-400 sm:text-[46px]">
                {fmt.moneyCompact(f.revenueInr)}
              </p>
            </div>
            <p className="text-[14px] leading-relaxed text-mist-300">
              {f.bookings
                ? `${fmt.full(f.bookings)} ${f.bookings === 1 ? "villa" : "villas"} booked, ${fmt.moneyCompact(f.revenueInr / f.bookings)} each on average.`
                : "No bookings in this period yet."}
            </p>
          </div>
          <ol className="space-y-3">
            {steps.map((s, i) => (
              <li key={s.label}>
                <Link href={s.href} className="group block">
                  <span className="flex items-baseline justify-between gap-3 text-[13px]">
                    <span className="text-mist-300 group-hover:text-mist-100">{s.label}</span>
                    <span className="tnum text-[15px] font-semibold text-mist-100">{fmt.full(s.value)}</span>
                  </span>
                  <span className="mt-1.5 block h-2 overflow-hidden rounded-full bg-ink-800">
                    <span
                      className={`block h-full rounded-full ${i === steps.length - 1 ? "bg-brand-400" : "bg-mist-400"}`}
                      style={{ width: `${s.value ? Math.max(3, (s.value / most) * 100) : 0}%` }}
                    />
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <div className="grid grid-cols-2 gap-3 xl:col-span-5">
        <Stat label="New leads" value={fmt.full(f.leads)} delta={leadsChange} sub={`${fmt.full(f.qualified)} qualified`} />
        <Stat label="Hot leads" value={fmt.full(f.hot)} delta={hotChange} sub={hotSub} />
        <Stat label="Visits completed" value={fmt.full(f.siteVisitsCompleted)} sub={`of ${fmt.full(f.siteVisits)} arranged`} />
        <Stat label="Follow-ups today" value={fmt.full(dueToday)} sub={dueLate ? `${fmt.full(dueLate)} overdue` : "None overdue"} />
      </div>
    </div>
  );
}
