import { pageContext } from "@/lib/page-context";
import { getSession, hasPermission } from "@/lib/auth/session";
import { nextOpenSlot, suggestSlots } from "@/lib/engine/besttime";
import { reachableUrl } from "@/lib/media/publishable";
import { adapterFor, connectionProblem, isUsableConnection } from "@/lib/platforms/registry";
import { isSampleAccount } from "@/lib/sample";
import { TopBar } from "@/components/shell";
import type { ComposerAccount, ComposerMedia } from "@/components/composer";
import { Composer } from "@/components/browser-only";
import { refusal } from "@/lib/auth/page-gate";

export const dynamic = "force-dynamic";

export default async function ComposePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const refused = await refusal();
  if (refused) return refused;

  const sp = await searchParams;
  const { db, brand, brandId } = await pageContext(sp);
  const canPublish = hasPermission(await getSession(), "marketing.publish");

  const accounts: ComposerAccount[] = db.connections
    .filter((c) => c.brandId === brandId && c.status !== "disconnected" && c.channel !== "whatsapp" && adapterFor(c.channel))
    .map((c) => {
      const a = adapterFor(c.channel)!;
      return {
        id: c.id, channel: c.channel, label: a.label, color: a.color, handle: c.handle,
        sample: isSampleAccount(c),
        problem: isUsableConnection(c) ? null : isSampleAccount(c) ? "A sample account shows example figures and cannot post. Connect the real one under Connections." : connectionProblem(c) ?? "Connect this account again.",
        captionLimit: a.capabilities.captionLimit, formats: a.capabilities.formats, firstComment: a.capabilities.supportsFirstComment,
      };
    });

  const editing = typeof sp.post === "string" ? db.posts.find((p) => p.id === sp.post && p.brandId === brandId && p.status !== "published") : undefined;
  const library = db.media.filter((m) => m.brandId === brandId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const shown = library.filter((m, i) => i < 48 || editing?.mediaIds.includes(m.id));
  const media: ComposerMedia[] = await Promise.all(
    shown.map(async (m) => ({
      id: m.id, kind: m.kind, width: m.width, height: m.height, durationSec: m.durationSec,
      url: m.src.startsWith("/") ? m.src : await reachableUrl(m.renders.jpeg ?? m.src).catch(() => null),
    })),
  );

  return (
    <>
      <TopBar brands={db.brands} brandId={brandId} title={editing ? "Edit post" : "Create a post"} subtitle={brand.name} />
      <div className="p-4 sm:p-6 lg:p-7">
        <Composer
          key={editing?.id ?? "new"}
          brandId={brandId}
          accounts={accounts}
          media={media}
          canPublish={canPublish}
          nextSlot={nextOpenSlot(db, brandId)}
          bestSlots={suggestSlots(db, brandId, { count: 3 }).map((s) => ({ iso: s.isoTime, reason: s.reason }))}
          initialCaption={typeof sp.text === "string" ? sp.text.slice(0, 5000) : ""}
          initialTime={typeof sp.at === "string" ? sp.at : undefined}
          post={editing}
        />
      </div>
    </>
  );
}
