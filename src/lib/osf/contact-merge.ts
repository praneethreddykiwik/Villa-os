/**
 * The contact directory: saved contacts plus everyone who has ever become a lead.
 *
 * Enquiries are saved as leads only, so a directory read from `villa_contacts`
 * alone stays empty however many people have written in. One person is one row:
 * leads join a contact by `contact_id`, else by phone number.
 */
export interface ContactRow {
  id: string;
  name: string | null;
  /** Null for people known only from Instagram. */
  phone: string | null;
  email: string | null;
  contact_type: string;
  company: string | null;
  notes: string | null;
  first_seen_at: string;
  last_seen_at: string;
  leadCount: number;
  /** Set when exactly one lead links here, so the row can deep-link to it. */
  leadId: string | null;
}

export interface ContactLead {
  id: string;
  contact_id: string | null;
  phone: string | null;
  name: string | null;
  email: string | null;
  pipeline_stage: string;
  first_contact_at: string;
  last_contact_at: string;
}

const digits = (phone: string | null) => (phone ?? "").replace(/\D/g, "");
const time = (iso: string) => new Date(iso).getTime() || 0;

export function mergeContacts(saved: Omit<ContactRow, "leadCount" | "leadId">[], leads: ContactLead[]): ContactRow[] {
  const all: ContactRow[] = [];
  const byId = new Map<string, ContactRow>();
  const byPhone = new Map<string, ContactRow>();
  const add = (row: ContactRow) => {
    all.push(row);
    byId.set(row.id, row);
    if (digits(row.phone)) byPhone.set(digits(row.phone), row);
    return row;
  };

  for (const contact of saved) add({ ...contact, leadCount: 0, leadId: null });

  for (const lead of leads) {
    const known = (lead.contact_id && byId.get(lead.contact_id)) || byPhone.get(digits(lead.phone));
    const row = known || add({
      id: lead.id,
      name: lead.name,
      phone: lead.phone,
      email: lead.email,
      contact_type: "buyer",
      company: null,
      notes: null,
      first_seen_at: lead.first_contact_at,
      last_seen_at: lead.last_contact_at,
      leadCount: 0,
      leadId: null,
    });
    row.leadCount += 1;
    row.leadId = row.leadCount === 1 ? lead.id : null;
    row.name = row.name?.trim() ? row.name : lead.name;
    row.email = row.email?.trim() ? row.email : lead.email;
    if (lead.pipeline_stage === "booked" && row.contact_type === "buyer") row.contact_type = "customer";
    if (time(lead.first_contact_at) < time(row.first_seen_at)) row.first_seen_at = lead.first_contact_at;
    if (time(lead.last_contact_at) > time(row.last_seen_at)) row.last_seen_at = lead.last_contact_at;
  }

  return all.sort((a, b) => time(b.last_seen_at) - time(a.last_seen_at));
}
