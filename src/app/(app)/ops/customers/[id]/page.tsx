import { SOURCE_LABELS } from "@/lib/crm/types";
import { sentence } from "@/lib/words";
import { dayMonthYear, fullStamp } from "@/lib/when";
import { notFound, redirect } from "next/navigation";
import { read } from "@/lib/db";
import { canAccessCustomer, can, sessionFromCookies } from "@/lib/ops/auth";
import { snapshot } from "@/lib/ops/customers";
import { sentimentTimeline } from "@/lib/ops/intelligence";
import { activeCase, caseProgress, checklistFor } from "@/lib/ops/loan";
import { buildBriefing } from "@/lib/ops/sales";
import { Badge, Bar, Card, SectionTitle, Stat } from "@/components/ui";
import { CustomerControls } from "@/components/ops/customer-controls";
import { SalesActions } from "@/components/ops/sales-actions";
import { refusal } from "@/lib/auth/page-gate";

export const dynamic = "force-dynamic";

/** Actor of a timeline row, so AI / human / customer / system are never confused. */
const ACTOR_TONE = { ai: "brand", human: "good", customer: "neutral", system: "neutral" } as const;

export default async function Customer360({ params }: { params: Promise<{ id: string }> }) {
  const refused = await refusal();
  if (refused) return refused;

  // params and the session are independent — resolve them together rather than
  // paying the session round trip after the params promise has already settled.
  const [{ id }, session] = await Promise.all([params, sessionFromCookies()]);
  if (!session) redirect("/ops");
  if (!(await canAccessCustomer(session, id))) redirect("/ops");

  const snap = snapshot(id);
  if (!snap) notFound();

  const db = read();
  const c = snap.customer;
  const loanCase = activeCase(id);
  const checklist = loanCase ? checklistFor(loanCase.id) : [];
  const progress = loanCase ? caseProgress(loanCase.id) : null;
  const briefing = buildBriefing(id);
  const mayReadDocuments = can(session, "document:read");
  const name = (mid?: string) => db.teamMembers.find((m) => m.id === mid)?.name ?? "Unassigned";

  const managers = db.teamMembers.filter((m) => m.orgId === session.orgId && m.role === "SALES_MANAGER" && m.active);
  const messages = db.opsMessages.filter((m) => m.customerId === id).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const timeline = db.auditEvents.filter((a) => a.customerId === id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const scores = db.scoreEvents.filter((s) => s.customerId === id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const documents = db.documents.filter((d) => d.customerId === id);

  return (
    <div className="space-y-6 p-4 sm:p-6 lg:p-7">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex-1">
          <h1 className="text-[24px] font-semibold leading-tight tracking-[-0.02em]">{c.name}</h1>
          <p className="text-[13px] text-mist-400">
            {c.phone}{c.email ? ` · ${c.email}` : ""} · {(SOURCE_LABELS as Record<string, string>)[c.source] ?? c.source} · added {dayMonthYear(c.createdAt)}
          </p>
        </div>
        <Badge tone="neutral">{sentence(c.leadStage)}</Badge>
        <Badge tone={c.salesControl === "HUMAN_CONTROL" ? "warn" : "good"}>Sales: {c.salesControl === "HUMAN_CONTROL" ? "person" : "AI"}</Badge>
        <Badge tone={c.loanControl === "HUMAN_CONTROL" ? "warn" : "good"}>Loan: {c.loanControl === "HUMAN_CONTROL" ? "person" : "AI"}</Badge>
        {c.optedOut && <Badge tone="bad">opted out</Badge>}
      </div>

      <div className="grid gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Stat label="Lead score" value={String(c.leadScore)} sub={scores[0] ? `was ${scores[0].previousScore}` : undefined} />
        <Stat label="Sentiment" value={sentence(c.sentiment)} sub={`${Math.round(c.sentimentConfidence * 100)}% sure${snap.trend === "UNKNOWN" ? "" : `, ${sentence(snap.trend).toLowerCase()}`}`} />
        <Stat label="Intent" value={sentence(c.intent)} />
        <Stat label="Financing" value={sentence(c.loanRequired)} />
        <Stat label="Sales owner" value={name(c.assignedSalesManagerId)} />
        <Stat label="Loan officer" value={name(c.assignedLoanOfficerId)} />
      </div>

      <CustomerControls
        customerId={id}
        salesControl={c.salesControl}
        loanControl={c.loanControl}
        canWriteSales={can(session, "sales:write")}
        canWriteLoan={can(session, "loan:write")}
        hasLoanCase={Boolean(loanCase)}
      />

      {can(session, "sales:write") && (
        <SalesActions
          customerId={id}
          managers={managers.map((m) => ({ id: m.id, name: m.name }))}
          assignedTo={c.assignedSalesManagerId}
          hasLoanCase={Boolean(loanCase)}
          loanCaseId={loanCase?.id}
        />
      )}

      <div className="grid gap-5 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <SectionTitle title="AI briefing" hint="What the AI knows about this customer so far" />
          <p className="mt-2 max-w-[75ch] whitespace-pre-wrap text-[14px] leading-relaxed text-mist-200">{briefing.text}</p>
        </Card>

        <Card>
          <SectionTitle title="Sentiment over time" hint="How the customer moved, and why" />
          <div className="space-y-2">
            {sentimentTimeline(id).slice(-8).map((e) => (
              <div key={e.id} className="flex items-start gap-2 text-[13px]">
                <Badge tone={["NEGATIVE", "VERY_NEGATIVE"].includes(e.sentiment) ? "bad" : ["POSITIVE", "VERY_POSITIVE"].includes(e.sentiment) ? "good" : "neutral"}>
                  {sentence(e.sentiment)}
                </Badge>
                <span className="min-w-0 flex-1">
                  <span className="block text-mist-300">{sentence(e.intent)}</span>
                  <span className="block text-[12px] text-mist-400">{e.reason}</span>
                </span>
                <span className="tnum shrink-0 text-[12px] text-mist-500">{dayMonthYear(e.createdAt)}</span>
              </div>
            ))}
            {!sentimentTimeline(id).length && <p className="text-[13px] text-mist-400">No readings yet.</p>}
          </div>
        </Card>
      </div>

      {loanCase && progress && (
        <Card>
          <SectionTitle
            title="Loan case"
            hint={`${sentence(loanCase.status)} · ${loanCase.loanType} · officer ${name(loanCase.assignedOfficerId)}`}
            action={
              can(session, "loan:write") ? (
                <a href={`/ops/loans/${loanCase.id}`} className="rounded-lg border border-ink-700 px-2.5 py-1.5 text-[13px] text-mist-200 hover:border-ink-600">
                  Open case workspace
                </a>
              ) : undefined
            }
          />
          <div className="mb-4 flex items-center gap-3">
            <Bar value={progress.requiredAccepted} max={Math.max(1, progress.requiredTotal)} color="var(--color-good-500)" />
            <span className="tnum shrink-0 text-[14px] font-semibold">{progress.completionPct}%</span>
            <span className="shrink-0 text-[12px] text-mist-400">{progress.requiredAccepted}/{progress.requiredTotal} required accepted</span>
          </div>

          <div className="overflow-x-auto">
          <table className="w-full text-[13px] min-w-[600px]">
            <thead>
              <tr className="border-b border-ink-700 text-left text-[12px]  text-mist-400">
                <th className="py-2 font-medium">Document</th>
                <th className="py-2 font-medium">Required</th>
                <th className="py-2 font-medium">Status</th>
                <th className="py-2 font-medium">Note</th>
                <th className="py-2 text-right font-medium">Updated</th>
              </tr>
            </thead>
            <tbody>
              {checklist.map((i) => (
                <tr key={i.id} className="border-b border-ink-700/60 last:border-0">
                  <td className="py-2 text-mist-200">{i.customerLabel}</td>
                  <td className="py-2 text-mist-400">{i.required ? "Required" : "Optional"}</td>
                  <td className="py-2">
                    <Badge tone={i.status === "ACCEPTED" ? "good" : i.status === "REJECTED" ? "bad" : ["UPLOADED", "UNDER_REVIEW"].includes(i.status) ? "warn" : "neutral"}>
                      {sentence(i.status)}
                    </Badge>
                  </td>
                  <td className="py-2 text-mist-400">{i.rejectionReason ?? "—"}</td>
                  <td className="tnum py-2 text-right text-mist-400">{dayMonthYear(i.updatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>

          <div className="mt-4">
            <div className="mb-2 text-[12px] font-semibold  text-mist-400">Documents</div>
            {!mayReadDocuments ? (
              <p className="rounded-lg border border-ink-700 bg-ink-850 px-3 py-2 text-[13px] text-mist-400">
                Hidden — your role does not have access to loan documents. Case status above is visible to sales so you
                can answer &ldquo;where is my application?&rdquo; without seeing the customer&rsquo;s financial records.
              </p>
            ) : (
              <div className="space-y-1.5">
                {documents.map((d) => (
                  <div key={d.id} className="flex flex-wrap items-center gap-2 text-[13px]">
                    <span className="text-mist-200">{d.filename}</span>
                    <span className="text-mist-500">{Math.round(d.sizeBytes / 1024)}KB</span>
                    <Badge tone={d.status === "ACCEPTED" ? "good" : d.status === "REJECTED" ? "bad" : "warn"}>{sentence(d.status)}</Badge>
                    {d.rejectionReason && <span className="text-bad-400">{d.rejectionReason}</span>}
                    <span className="tnum ml-auto text-[12px] text-mist-400">
                      {d.uploadedBy} · {fullStamp(d.createdAt)}
                    </span>
                  </div>
                ))}
                {!documents.length && <p className="text-[13px] text-mist-400">No documents received yet.</p>}
              </div>
            )}
          </div>
        </Card>
      )}

      <div className="grid gap-5 xl:grid-cols-2">
        <Card>
          <SectionTitle title="Conversation" hint="Raw messages, preserved alongside the structured extraction" />
          <div className="max-h-[420px] space-y-2 overflow-y-auto">
            {messages.map((m) => (
              <div key={m.id} className={m.direction === "inbound" ? "" : "pl-8"}>
                <div className={`rounded-lg border px-3 py-2 text-[13px] ${m.direction === "inbound" ? "border-ink-700 bg-ink-850" : "border-brand-500/30 bg-brand-500/[0.06]"}`}>
                  <div className="mb-1 flex items-center gap-2">
                    <Badge tone={ACTOR_TONE[m.authorType]}>{m.authorType}</Badge>
                    {m.automated && <Badge tone="neutral">automated</Badge>}
                    <span className="tnum ml-auto text-[12px] text-mist-400">{fullStamp(m.createdAt)}</span>
                  </div>
                  <p className="leading-relaxed text-mist-200">{m.body}</p>
                </div>
              </div>
            ))}
            {!messages.length && <p className="text-[13px] text-mist-400">No messages yet.</p>}
          </div>
        </Card>

        <Card>
          <SectionTitle title="Activity timeline" hint="Every material event, newest first" />
          <div className="max-h-[420px] space-y-1.5 overflow-y-auto">
            {timeline.map((t) => (
              <div key={t.id} className="flex items-start gap-2 text-[13px]">
                <span className="tnum w-32 shrink-0 text-mist-400">{fullStamp(t.createdAt)}</span>
                <Badge tone={ACTOR_TONE[t.actorType]}>{t.actorType}</Badge>
                <span className="min-w-0 flex-1">
                  <span className="text-mist-200">{t.action.replace(/[._]/g, " ")}</span>
                  {t.actorId && <span className="text-mist-500"> · {name(t.actorId)}</span>}
                </span>
              </div>
            ))}
            {!timeline.length && <p className="text-[13px] text-mist-400">Nothing recorded yet.</p>}
          </div>
        </Card>
      </div>
    </div>
  );
}
