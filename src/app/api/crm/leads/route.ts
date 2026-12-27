import { notText, readBody } from "@/lib/api-body";
import { NextResponse } from "next/server";
import { mutate, read, resolveBrandId } from "@/lib/db";
import { uid } from "@/lib/ids";
import { scoreLead } from "@/lib/crm/rules";
import { logActivity } from "@/lib/engine/publisher";
import type { Lead, LeadStatus } from "@/lib/crm/types";
import { guard } from "@/lib/auth/guard";
import { apiError } from "@/lib/auth/http";
import { actorLabel, assertBrandAccess, getSession, requireSession } from "@/lib/auth/session";
import { emit } from "@/lib/events/bus";

/**
 * What a webhook subscriber is told about a lead.
 *
 * An explicit projection, not the record: a lead accumulates internal fields
 * (scores, KYC state, broker commercials) and spreading it would post each new
 * one to every registered endpoint the moment it was added.
 */
function leadEvent(lead: Lead): Record<string, unknown> {
  return {
    leadId: lead.id,
    brandId: lead.brandId,
    name: lead.name,
    phone: lead.phone,
    email: lead.email,
    city: lead.city,
    status: lead.status,
    source: lead.source,
    score: lead.score,
    assignedTo: lead.assignedTo,
    projectInterest: lead.projectInterest,
  };
}

/**
 * Move a lead, reassign it, or update KYC.
 *
 * Stage changes stamp the milestone dates the rules engine reads
 * (`siteVisitAt`, `tokenPaidAt`, `wonAt`), so advancing a lead automatically
 * schedules the obligations that stage implies — no separate "create reminder"
 * step for a person to forget.
 */
export async function PATCH(req: Request) {
  try {
    const denied = await guard("customers.write");
    if (denied) return denied;

    const actor = actorLabel(await getSession());

    const body = ((await readBody(req)) as unknown) as {
      leadId: string;
      status?: LeadStatus;
      assignedTo?: string;
      kycStatus?: Lead["kycStatus"];
      siteVisitAt?: string;
    };

    const wrong = notText(body, "leadId", "status", "assignedTo", "kycStatus", "siteVisitAt");
    if (wrong) return NextResponse.json({ ok: false, error: `${wrong} must be text.` }, { status: 400 });
    if (!body.leadId) {
      return NextResponse.json({ ok: false, error: "leadId is required" }, { status: 400 });
    }

    const dbData = read();
    const before = dbData.leads.find((l) => l.id === body.leadId)?.status;
    const targetLead = dbData.leads.find((l) => l.id === body.leadId);
    
    if (!targetLead) {
      return NextResponse.json({ ok: false, error: "lead not found" }, { status: 404 });
    }

    assertBrandAccess(await requireSession(), targetLead.brandId);

    const result = mutate((db) => {
      const lead = db.leads.find((l) => l.id === body.leadId);
      if (!lead) return null;
      const now = new Date().toISOString();

      if (body.status && body.status !== lead.status) {
        lead.status = body.status;
        if (body.status === "site_visit_scheduled" && !lead.siteVisitAt) {
          lead.siteVisitAt = new Date(Date.now() + 3 * 86400000).toISOString();
        }
        if (body.status === "booking_token_paid" && !lead.tokenPaidAt) lead.tokenPaidAt = now;
        if (body.status === "won" && !lead.wonAt) lead.wonAt = now;
        if (body.status !== "new") lead.lastContactedAt = lead.lastContactedAt ?? now;
      }

      if (body.assignedTo) lead.assignedTo = body.assignedTo;
      if (body.kycStatus) lead.kycStatus = body.kycStatus;
      if (body.siteVisitAt) lead.siteVisitAt = body.siteVisitAt;

      lead.updatedAt = now;
      lead.score = scoreLead(lead);
      return lead;
    });

    if (!result) return NextResponse.json({ ok: false, error: "lead not found" }, { status: 404 });
    logActivity(result.brandId, "crm", `Lead "${result.name}" → ${result.status.replace(/_/g, " ")}`, actor);
    
    if (body.status && body.status !== before) {
      emit("lead.stage_changed", { ...leadEvent(result), previousStatus: before, changedBy: actor });
    }
    return NextResponse.json({ ok: true, lead: result });
  } catch (error) {
    return apiError(error);
  }
}

/** Create a lead — used by the manual add form and by inbound lead capture. */
export async function POST(req: Request) {
  try {
    const denied = await guard("customers.write");
    if (denied) return denied;

    const actor = actorLabel(await getSession());

    const body = ((await readBody(req)) as unknown) as Partial<Lead> & { brandId: string; name: string; phone: string };
    
    const wrong = notText(body, "brandId", "name", "phone", "email", "city", "status", "source", "brokerId", "projectInterest", "unitType", "assignedTo", "notes");
    if (wrong) return NextResponse.json({ ok: false, error: `${wrong} must be text.` }, { status: 400 });
    if (!body.brandId || !body.name || !body.phone) {
      return NextResponse.json({ ok: false, error: "Missing required fields: brandId, name, phone" }, { status: 400 });
    }
    
    const dbData = read();
    assertBrandAccess(await requireSession(), body.brandId);

    const now = new Date().toISOString();

    const lead: Lead = {
      id: uid("lead"),
      brandId: body.brandId,
      name: body.name,
      phone: body.phone,
      email: body.email,
      city: body.city ?? "",
      status: body.status ?? "new",
      budgetMin: body.budgetMin ?? 0,
      budgetMax: body.budgetMax ?? 0,
      source: body.source ?? "website",
      brokerId: body.brokerId,
      projectInterest: body.projectInterest ?? "",
      unitType: body.unitType ?? "",
      assignedTo: body.assignedTo ?? "Unassigned",
      score: 0,
      isHNWI: (body.budgetMax ?? 0) >= 8e7,
      kycStatus: "not_started",
      notes: body.notes,
      createdAt: now,
      updatedAt: now,
      tags: body.tags ?? [],
    };
    lead.score = scoreLead(lead);

    mutate((db) => void db.leads.push(lead));
    logActivity(lead.brandId, "crm", `New lead captured: ${lead.name}`, actor);
    emit("lead.created", leadEvent(lead));
    return NextResponse.json({ ok: true, lead });
  } catch (error) {
    return apiError(error);
  }
}

export async function GET(req: Request) {
  try {
    const denied = await guard("customers.read");
    if (denied) return denied;

    const url = new URL(req.url);
    const db = read();
    const brandId = resolveBrandId(db, url.searchParams.get("brand"));
    assertBrandAccess(await requireSession(), brandId);

    return NextResponse.json({ ok: true, leads: db.leads.filter((l) => l.brandId === brandId) });
  } catch (error) {
    return apiError(error);
  }
}
