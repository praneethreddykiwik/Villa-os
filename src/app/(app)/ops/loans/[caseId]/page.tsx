import { sentence } from "@/lib/words";
import { clock, dayMonthYear, fullStamp } from "@/lib/when";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, CheckCircle2 } from "lucide-react";
import { read } from "@/lib/db";
import { canAccessCustomer, sessionFromCookies } from "@/lib/ops/auth";
import { getConfig } from "@/lib/ops/config";
import { caseProgress, checklistFor, getCase } from "@/lib/ops/loan";
import { documentsFor } from "@/lib/ops/documents";
import { Badge, Bar, Card, SectionTitle, Stat } from "@/components/ui";
import { ChecklistEditor } from "@/components/ops/checklist-editor";
import { CaseControls } from "@/components/ops/case-controls";
import { refusal } from "@/lib/auth/page-gate";

export const dynamic = "force-dynamic";

/** The loan officer's working surface for one case. */
export default async function LoanCasePage({ params }: { params: Promise<{ caseId: string }> }) {
  const refused = await refusal();
  if (refused) return refused;

  // params and the session are independent — resolve them together.
  const [{ caseId }, session] = await Promise.all([params, sessionFromCookies()]);
  if (!session) redirect("/ops");
  if (!["ADMIN", "LOAN_OFFICER"].includes(session.role)) redirect("/ops");

  const loanCase = getCase(caseId);
  if (!loanCase || loanCase.orgId !== session.orgId) notFound();
  if (!(await canAccessCustomer(session, loanCase.customerId))) redirect("/ops/loans");

  const db = read();
  const customer = db.customers.find((c) => c.id === loanCase.customerId);
  const items = checklistFor(caseId);
  const progress = caseProgress(caseId);
  const documents = documentsFor(loanCase.customerId);
  const cfg = getConfig(session.orgId);
  const followUps = db.followUps.filter((f) => f.loanCaseId === caseId);
  const nextFollowUp = followUps
    .filter((f) => f.status === "SCHEDULED")
    .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))[0];
  const officers = db.teamMembers.filter((m) => m.orgId === session.orgId && m.role === "LOAN_OFFICER" && m.active);

  return (
    <div className="space-y-5 p-4 sm:p-6 lg:p-7">
      <Link href="/ops/loans" className="inline-flex items-center gap-1.5 text-[13px] text-mist-400 hover:text-mist-100">
        <ArrowLeft size={13} /> All cases
      </Link>

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex-1">
          <h1 className="text-[24px] font-semibold leading-tight tracking-[-0.02em]">{customer?.name ?? "Unknown customer"}</h1>
          <p className="text-[13px] text-mist-400">
            {customer?.phone} · {loanCase.loanType}
            {loanCase.requestedAmount ? ` · requested ${loanCase.requestedAmount.toLocaleString("en-IN")}` : ""} · opened{" "}
            {dayMonthYear(loanCase.createdAt)}
          </p>
        </div>
        <Badge tone={loanCase.status === "READY_FOR_ANALYSIS" ? "good" : loanCase.status === "DOCUMENTS_INCOMPLETE" ? "bad" : "neutral"}>
          {sentence(loanCase.status)}
        </Badge>
        {customer && (
          <Badge tone={customer.loanControl === "HUMAN_CONTROL" ? "warn" : "good"}>
            {customer.loanControl === "HUMAN_CONTROL" ? "Person in charge" : "AI answering"}
          </Badge>
        )}
        <Link href={`/ops/customers/${loanCase.customerId}`} className="rounded-lg border border-ink-700 px-2.5 py-1.5 text-[13px] text-mist-200 hover:border-ink-600">
          Customer 360
        </Link>
      </div>

      <div className="grid gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Stat label="Completion" value={`${progress.completionPct}%`} sub={`${progress.requiredAccepted}/${progress.requiredTotal} required`} />
        <Stat label="Awaiting review" value={String(progress.awaitingReview.length)} sub="your action" />
        <Stat label="Missing" value={String(progress.missing.length)} sub="with the customer" />
        <Stat label="Rejected" value={String(progress.rejected.length)} sub="replacements needed" />
        <Stat label="Documents" value={String(documents.length)} sub="received all-time" />
        <Stat
          label="Next follow-up"
          value={nextFollowUp ? dayMonthYear(nextFollowUp.scheduledAt) : "—"}
          sub={nextFollowUp ? clock(nextFollowUp.scheduledAt) : "none scheduled"}
        />
      </div>

      {loanCase.status === "READY_FOR_ANALYSIS" && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-good-500/40 bg-good-500/10 px-4 py-3">
          <CheckCircle2 size={16} className="text-good-400" />
          <div className="flex-1 text-[14px] text-mist-100">
            <span className="font-semibold">Ready for analysis.</span>{" "}
            {progress.awaitingReview.length > 0
              ? `Every required document is in — ${progress.awaitingReview.length} still need your accept/reject decision.`
              : "Every required document has been accepted. The customer has been told the loan officer will call."}
            {loanCase.readyForReviewAt ? ` Since ${fullStamp(loanCase.readyForReviewAt)}.` : ""}
          </div>
        </div>
      )}

      <Card>
        <div className="flex items-center gap-3">
          <Bar value={progress.requiredAccepted} max={Math.max(1, progress.requiredTotal)} color="var(--color-good-500)" />
          <span className="tnum shrink-0 text-[15px] font-semibold">{progress.completionPct}%</span>
        </div>
        <p className="mt-2 text-[13px] text-mist-400">
          Completion counts accepted <em>required</em> items only. Once every required document is received the case moves to
          &ldquo;Ready for analysis&rdquo; and you are notified — the assistant tells the customer everything was received, and says nothing about approval.
        </p>
      </Card>

      <CaseControls
        loanCaseId={caseId}
        customerId={loanCase.customerId}
        status={loanCase.status}
        officers={officers.map((o) => ({ id: o.id, name: o.name }))}
        assignedOfficerId={loanCase.assignedOfficerId}
        loanControl={customer?.loanControl ?? "AI_ACTIVE"}
      />

      <ChecklistEditor
        loanCaseId={caseId}
        items={items}
        documents={documents.map((d) => ({
          id: d.id,
          checklistItemId: d.checklistItemId,
          filename: d.filename,
          sizeBytes: d.sizeBytes,
          status: d.status,
          createdAt: d.createdAt,
          rejectionReason: d.rejectionReason,
        }))}
        templates={cfg.checklistTemplates.map((t) => ({ id: t.id, name: t.name, count: t.items.length }))}
      />

      {loanCase.officerNotes.length > 0 && (
        <Card>
          <SectionTitle title="Case notes" />
          <ul className="space-y-1 text-[13px] text-mist-300">
            {loanCase.officerNotes.map((n, i) => (
              <li key={i}>· {n}</li>
            ))}
          </ul>
        </Card>
      )}

      <Card>
        <SectionTitle title="Follow-up activity" hint="What the assistant has done and what it will do next" />
        <div className="space-y-1.5">
          {followUps.map((f) => (
            <div key={f.id} className="flex flex-wrap items-center gap-2 text-[13px]">
              <Badge tone={f.status === "ESCALATED" ? "bad" : f.status === "SCHEDULED" ? "brand" : "neutral"}>{sentence(f.status)}</Badge>
              <span className="text-mist-200">{f.kind.replace(/_/g, " ").toLowerCase()}</span>
              <span className="text-mist-400">{f.reason}</span>
              <span className="tnum ml-auto text-[12px] text-mist-400">
                {f.attempts}/{f.maxAttempts} attempts · next {fullStamp(f.scheduledAt)}
              </span>
            </div>
          ))}
          {!followUps.length && <p className="text-[13px] text-mist-400">No follow-ups scheduled yet.</p>}
        </div>
      </Card>
    </div>
  );
}
