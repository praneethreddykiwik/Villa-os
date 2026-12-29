import { sentence } from "../words";
import { db } from "./supabase";

/**
 * The activity feed — one row per notable event across every lead.
 *
 * Messages already live in villa_messages; this table records the things that
 * happen *around* a conversation (stage moves, follow-up dispatches, inventory
 * edits) so a rep opening a lead sees the whole story, not just chat.
 */

export interface Activity {
  id: string;
  lead_id: string | null;
  actor: string | null;
  activity_type: string;
  description: string;
  channel: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export type ActivityWithLead = Activity & {
  villa_leads: { id: string; name: string | null; phone: string } | null;
};

export interface LogActivityInput {
  leadId?: string | null;
  actorName?: string | null;
  type: string;
  description: string;
  channel?: string | null;
  metadata?: Record<string, unknown>;
}

/** Badge label + colour per known activity type. Unknown types fall back. */
const ACTIVITY_STYLES: Record<string, { label: string; className: string }> = {
  lead_created: { label: "New lead", className: "bg-[var(--color-gold-soft)] text-[var(--color-gold-300)]" },
  message_received: { label: "Inbound", className: "bg-[var(--color-raised)] text-[var(--color-muted)]" },
  message_sent: { label: "Outbound", className: "bg-[var(--color-raised)] text-[var(--color-gold-600)]" },
  stage_changed: { label: "Stage", className: "bg-[color-mix(in_oklab,var(--c-info)_14%,transparent)] text-[var(--c-info)]" },
  handoff: { label: "Handoff", className: "bg-[var(--color-gold-soft)] text-[var(--color-gold-300)]" },
  site_visit: { label: "Site visit", className: "bg-[color-mix(in_oklab,var(--c-good)_14%,transparent)] text-[var(--c-good)]" },
  follow_up_scheduled: { label: "Follow-up set", className: "bg-[color-mix(in_oklab,var(--c-warn)_14%,transparent)] text-[var(--c-warn)]" },
  follow_up_sent: { label: "Follow-up sent", className: "bg-[var(--color-gold-soft)] text-[var(--color-gold-300)]" },
  follow_up_manual: { label: "Needs a human", className: "bg-[var(--color-gold-soft)] text-[var(--color-gold-300)]" },
  follow_up_failed: { label: "Send failed", className: "bg-[color-mix(in_oklab,var(--c-bad)_14%,transparent)] text-[var(--c-bad)]" },
  follow_up_skipped: { label: "Skipped", className: "bg-[var(--color-raised)] text-[var(--color-muted)]" },
  inventory_updated: { label: "Inventory", className: "bg-[color-mix(in_oklab,var(--c-info)_14%,transparent)] text-[var(--c-info)]" },
  booking: { label: "Booking", className: "bg-[color-mix(in_oklab,var(--c-good)_14%,transparent)] text-[var(--c-good)]" },
  note: { label: "Note", className: "bg-[var(--color-raised)] text-[var(--color-muted)]" },
};

export function activityBadge(type: string): { label: string; className: string } {
  return (
    ACTIVITY_STYLES[type] ?? {
      label: sentence(type),
      className: "bg-[var(--color-raised)] text-[var(--color-muted)]",
    }
  );
}

/**
 * Records one event. Never throws.
 *
 * Callers are things like the WhatsApp reply path and the cron dispatcher — an
 * audit-trail write must not be able to fail the customer-facing work that
 * triggered it, and Supabase being unconfigured must not crash a caller either.
 */
export async function logActivity(input: LogActivityInput): Promise<void> {
  try {
    await db()
      .from("villa_activities")
      .insert({
        lead_id: input.leadId ?? null,
        actor: input.actorName ?? null,
        activity_type: input.type,
        description: input.description,
        channel: input.channel ?? null,
        metadata: input.metadata ?? {},
      });
  } catch {
    // Intentionally silent — see the doc comment above.
  }
}

export async function listActivities(limit = 100): Promise<ActivityWithLead[]> {
  const { data } = await db()
    .from("villa_activities")
    .select("*, villa_leads(id, name, phone)")
    .order("created_at", { ascending: false })
    .limit(limit);
  return (data ?? []) as ActivityWithLead[];
}

export async function activitiesForLead(leadId: string, limit = 50): Promise<Activity[]> {
  const { data } = await db()
    .from("villa_activities")
    .select("*")
    .eq("lead_id", leadId)
    .order("created_at", { ascending: false })
    .limit(limit);
  return (data ?? []) as Activity[];
}
