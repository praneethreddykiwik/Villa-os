import Link from "next/link";
import { AlertCircle, Plug, Save, Shield } from "lucide-react";
import { Card, PageHeader, SetupNotice, formatDate } from "@/components/osf/ui";
import { gatedLoad } from "@/lib/osf/queries";
import { loadTenant, logoIsSameOrigin } from "@/lib/osf/settings";
import { refusal } from "@/lib/auth/page-gate";

export const dynamic = "force-dynamic";

type Search = Record<string, string | string[] | undefined>;

/** Common IANA zones for an Indian developer with NRI buyers. The field is free text. */
const TIMEZONES = [
  "Asia/Kolkata",
  "Asia/Dubai",
  "Asia/Singapore",
  "Europe/London",
  "America/New_York",
  "America/Los_Angeles",
  "Australia/Sydney",
];

export default async function SettingsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const refused = await refusal();
  if (refused) return refused;

  const sp = await searchParams;
  const error = Array.isArray(sp.error) ? sp.error[0] : sp.error;

  const page = await gatedLoad({ table: "villa_tenant", migration: "001_schema.sql" }, loadTenant);

  if (!page.ok) {
    return (
      <>
        <PageHeader title="Settings" />
        <SetupNotice missing={page.missing} detail={page.error} />
      </>
    );
  }

  const tenant = page.data;

  return (
    <>
      <PageHeader
        title="Settings"
        sub={
          tenant
            ? `Organisation details, last saved ${formatDate(tenant.updated_at)}. These appear in the content studio's mockups and on exported reports.`
            : "No organisation record exists yet. Fill this in and save to create it."
        }
      />

      {error && (
        <div className="mb-5 flex items-start gap-2 rounded-xl border border-[color-mix(in_oklab,var(--c-bad)_30%,transparent)] bg-[color-mix(in_oklab,var(--c-bad)_8%,transparent)] px-4 py-3 text-sm text-[var(--color-danger)]">
          <AlertCircle size={15} strokeWidth={2} aria-hidden className="mt-0.5 shrink-0" />
          {error}
        </div>
      )}

      <div className="grid gap-4 xl:grid-cols-3">
        <Card
          title="Organisation"
          hint="Your company details, used across the dashboard."
          className="xl:col-span-2"
        >
          <form action="/api/osf/settings" method="POST" className="space-y-4">
            <input type="hidden" name="action" value="tenant" />
            <input type="hidden" name="next" value="/inbox/whatsapp/settings" />

            <div className="grid gap-4 sm:grid-cols-2">
              <Labelled label="Organisation name" hint="Shown on post previews.">
                <input
                  name="orgName"
                  required
                  maxLength={120}
                  defaultValue={tenant?.org_name ?? ""}
                  className="field"
                  placeholder="Glentree Homes"
                />
              </Labelled>

              <Labelled label="Legal entity" hint="The name on agreements and receipts.">
                <input
                  name="legalEntity"
                  maxLength={160}
                  defaultValue={tenant?.legal_entity ?? ""}
                  className="field"
                  placeholder="Glentree Developers Pvt Ltd"
                />
              </Labelled>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Labelled label="Primary phone">
                <input
                  name="primaryPhone"
                  maxLength={32}
                  defaultValue={tenant?.primary_phone ?? ""}
                  className="field"
                  placeholder="+91 90000 00000"
                />
              </Labelled>

              <Labelled label="Primary email">
                <input
                  name="primaryEmail"
                  type="email"
                  defaultValue={tenant?.primary_email ?? ""}
                  className="field"
                  placeholder="sales@example.com"
                />
              </Labelled>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Labelled label="Website" hint="Shown as the link in ad previews.">
                <input
                  name="website"
                  type="url"
                  defaultValue={tenant?.website ?? ""}
                  className="field"
                  placeholder="https://example.com"
                />
              </Labelled>

              <Labelled
                label="Logo"
                hint="The address of your logo picture on this site."
              >
                <input
                  name="logoUrl"
                  defaultValue={tenant?.logo_url ?? ""}
                  className="field"
                  placeholder="/logo.png"
                />
                {tenant?.logo_url && !logoIsSameOrigin(tenant.logo_url) && (
                  <span className="mt-1.5 block text-[12px] leading-relaxed text-[var(--color-warm)]">
                    Saved, but it will not show because it is on another website.
                  </span>
                )}
              </Labelled>
            </div>

            <Labelled label="Address">
              <textarea
                name="address"
                rows={2}
                maxLength={500}
                defaultValue={tenant?.address ?? ""}
                className="field resize-y"
              />
            </Labelled>

            <div className="grid gap-4 sm:grid-cols-2">
              <Labelled label="Currency" hint="Three letters, such as INR.">
                <input
                  name="currency"
                  maxLength={3}
                  defaultValue={tenant?.currency ?? "INR"}
                  className="field uppercase"
                  placeholder="INR"
                />
              </Labelled>

              <Labelled label="Timezone">
                <input
                  name="timezone"
                  list="timezones"
                  defaultValue={tenant?.timezone ?? "Asia/Kolkata"}
                  className="field"
                />
                <datalist id="timezones">
                  {TIMEZONES.map((tz) => (
                    <option key={tz} value={tz} />
                  ))}
                </datalist>
              </Labelled>
            </div>

            <button type="submit" className="btn-gold">
              <Save size={14} strokeWidth={2} aria-hidden />
              {tenant ? "Save changes" : "Create organisation record"}
            </button>
          </form>
        </Card>

        <div className="space-y-4">
          <Card title="Where these are used">
              <ul className="space-y-2 text-sm leading-relaxed text-[var(--color-muted)]">
                <li>The name and logo appear on post previews.</li>
                <li>The website appears in ad previews.</li>
                <li>The legal name and address are kept for agreements.</li>
                <li>All prices are shown in rupees, whatever the currency says here.</li>
              </ul>
            </Card>

          <Card title="More settings">
            <div className="space-y-2">
              <Link
                href="/inbox/whatsapp/settings/team"
                className="flex items-center gap-3 rounded-xl border border-[var(--color-line)] bg-[var(--color-void)]/40 px-4 py-3 transition hover:border-[var(--color-line-strong)]"
              >
                <Shield size={15} strokeWidth={1.75} aria-hidden className="text-[var(--color-gold-500)]" />
                <span>
                  <span className="block text-sm font-medium text-[var(--color-ink)]">Team &amp; roles</span>
                  <span className="block text-xs text-[var(--color-muted)]">Roster and the permission matrix</span>
                </span>
              </Link>
              <Link
                href="/inbox/whatsapp/settings/integrations"
                className="flex items-center gap-3 rounded-xl border border-[var(--color-line)] bg-[var(--color-void)]/40 px-4 py-3 transition hover:border-[var(--color-line-strong)]"
              >
                <Plug size={15} strokeWidth={1.75} aria-hidden className="text-[var(--color-gold-500)]" />
                <span>
                  <span className="block text-sm font-medium text-[var(--color-ink)]">Connected accounts</span>
                  <span className="block text-xs text-[var(--color-muted)]">
                    See what is set up and what is not
                  </span>
                </span>
              </Link>
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}

function Labelled({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {hint && <span className="mt-0.5 block text-[12px] leading-tight text-[var(--color-faint)]">{hint}</span>}
      <span className="mt-1.5 block">{children}</span>
    </label>
  );
}
