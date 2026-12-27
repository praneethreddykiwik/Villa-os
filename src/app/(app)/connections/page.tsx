import { pageContext } from "@/lib/page-context";
import { settingLabel, showOperatorDetail } from "@/lib/whitelabel";
import { channelMeta, isUsableConnection, connectionProblem } from "@/lib/platforms/registry";
import { webhookHealth } from "@/lib/platforms/health";
import { ChannelHealthPanel, type ChannelHealthRow } from "@/components/channel-health";
import { DRIVER } from "@/lib/platforms/types";
import { TopBar } from "@/components/shell";
import { Card, SectionTitle, Badge } from "@/components/ui";
import { ConnectPanel, type ConnectRow } from "@/components/connect-panel";
import { CONNECT_SPECS } from "@/lib/platforms/oauth";
import { UPLOAD_POST_PREFIX } from "@/lib/uploadpost/connections";
import { getSession, hasPermission } from "@/lib/auth/session";
import { refusal } from "@/lib/auth/page-gate";

export const dynamic = "force-dynamic";

export default async function ConnectionsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const refused = await refusal();
  if (refused) return refused;

  const sp = await searchParams;
  const { db, brand, brandId } = await pageContext(sp);
  const connections = db.connections.filter((c) => c.brandId === brandId);
  // Connector-backed rows carry a vendor-prefixed id; only admins see the raw value.
  const isAdmin = hasPermission(await getSession(), "users.manage");

  return (
    <>
      <TopBar
        brands={db.brands}
        brandId={brandId}
        title="Channels &amp; Connections"
        subtitle={`${connections.length} accounts on ${brand.name}`}
        right={<Badge tone={DRIVER === "live" ? "good" : "warn"}>{DRIVER === "live" ? "Publishing on" : "Publishing off"}</Badge>}
      />

      <div className="space-y-6 p-4 sm:p-6 lg:p-7">
        <ConnectPanel
          brandId={brandId}
          rows={CONNECT_SPECS.map<ConnectRow>((spec) => {
            const existing = connections.find((c) => c.channel === spec.channel);
            return {
              channel: spec.channel,
              label: spec.label,
              color: spec.color,
              connected: existing ? isUsableConnection(existing) : false,
              problem: existing ? connectionProblem(existing) : null,
              status: existing?.status,
              handle: existing?.handle,
              scopes: spec.scopes,
              unlocks: spec.unlocks,
              notes: spec.notes,
              ready: spec.envVars.every((v) => Boolean(process.env[v]?.trim())),
              // Plain-language on a client install, raw names for the vendor.
              // Deduped because two variables can mean the same thing to a reader.
              envVars: showOperatorDetail()
                ? spec.envVars
                : Array.from(new Set(spec.envVars.map(settingLabel))),
            };
          })}
        />

        {/*
          The live grid replaces the old read-out of stored fields. Those fields
          described what was written at connect time, not whether the credential
          still works — which is the only question this screen exists to answer.
        */}
        <ChannelHealthPanel
          brandId={brandId}
          initialWebhooks={webhookHealth()}
          initial={connections.map<ChannelHealthRow>((c) => {
            const meta = channelMeta(c.channel);
            const problem = connectionProblem(c);
            return {
              channel: c.id,
              label: meta.label,
              color: meta.color,
              handle: c.handle,
              tokenExpiresAt: c.tokenExpiresAt,
              lastSyncedAt: c.lastSyncedAt,
              state: isUsableConnection(c) ? "unchecked" : "absent",
              detail: problem ?? "Checking with the platform\u2026",
            };
          })}
        />

        <Card>
          <SectionTitle title="How publishing works" />
          <ul className="space-y-1.5 text-[13px] leading-relaxed text-mist-300">
            <li>· Each account gets its own copy of a post. If one account fails, the others still go out.</li>
            <li>· Before publishing, each network is asked how many posts are still allowed today. If the limit is reached, the post waits.</li>
            <li>· If a network is busy, the post is tried again after 2, 10 and 45 minutes. If the network refuses it, for example because the text is too long, the calendar shows why.</li>
            <li>· A post is never sent twice. If sending is interrupted, it waits for you to check the account and press Try again.</li>
          </ul>
        </Card>
      </div>
    </>
  );
}
