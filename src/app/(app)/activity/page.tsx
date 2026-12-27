import { stamp } from "@/lib/when";
import { plainError } from "@/lib/plain-error";
import { pageContext } from "@/lib/page-context";
import { TopBar } from "@/components/shell";
import { Card, SectionTitle, Badge } from "@/components/ui";
import { refusal } from "@/lib/auth/page-gate";

export const dynamic = "force-dynamic";

/** Log lines keep the raw reason; people get the plain one. */
function readable(message: string): string {
  const failed = /^(\w+) failed \(attempt \d+\/\d+\): (.*?)(?: — giving up)?$/.exec(message);
  if (!failed) return message;
  const network = failed[1][0].toUpperCase() + failed[1].slice(1);
  return `${network} post did not go out. ${plainError(failed[2], network)}`;
}

export default async function ActivityPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const refused = await refusal();
  if (refused) return refused;

  const sp = await searchParams;
  const { db, brand, brandId } = await pageContext(sp);
  const items = db.activity.filter((a) => a.brandId === brandId);

  return (
    <>
      <TopBar brands={db.brands} brandId={brandId} title="Activity" subtitle={`Everything the system and the team did · ${brand.name}`} />
      <div className="p-4 sm:p-6 lg:p-7">
        <Card>
          <SectionTitle title="What happened" hint="Newest first. Anything done automatically says system or ai." />
          <div className="space-y-0">
            {items.map((a, i) => (
              <div key={a.id} className="flex flex-wrap gap-x-3 gap-y-1 border-b border-ink-800/60 py-2.5 last:border-0">
                <span className="tnum w-32 shrink-0 text-[12px] text-mist-400">
                  {stamp(a.at)}
                </span>
                <Badge tone={a.actor === "ai" ? "brand" : a.actor === "system" ? "neutral" : "good"}>{a.actor}</Badge>
                <span className="order-last min-w-0 basis-full break-words text-[14px] text-mist-200 sm:order-none sm:flex-1 sm:basis-0">{readable(a.message)}</span>
                <span className="ml-auto text-[12px] text-mist-500">{a.kind.replace(/_/g, " ")}</span>
              </div>
            ))}
            {!items.length && <p className="py-6 text-center text-[13px] text-mist-400">Nothing logged yet.</p>}
          </div>
        </Card>
      </div>
    </>
  );
}
