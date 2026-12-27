import {
  AuthError as CoreAuthError, getSession, requirePermission,
  assertCustomerAccess as coreAssertCustomerAccess, type Permission as CorePermission, type Session as CoreSession,
} from "../auth/session";
import { read } from "../db";
import { syncTeamMembers } from "./seed";
import { keepAlive } from "../background";

/**
 * Adapter from the ops module's permission vocabulary onto the single
 * Supabase-backed authorisation system.
 *
 * The ops layer was written against a local session store with colon-separated
 * permission names. That store is gone — Supabase Auth plus the `role_permissions`
 * table is now the only source of truth. Rather than rename twenty call sites in
 * one pass, this maps the old names onto the real ones so every existing route
 * is enforced against real roles today.
 */

export type { CoreSession as Session };
export const AuthError = CoreAuthError;

/**
 * Old name → the permission actually granted in the database.
 *
 * `document:download` used to sit here mapped to `documents.read`, the same
 * target as `document:read`. The download handler authorised on `document:read`
 * and then re-checked `document:download` as a deliberate "second lock", so the
 * second check tested a condition the first had already proved: it could not
 * fail, for anybody, ever. That is worse than having no second lock, because
 * the comment above the handler said there was one and everybody downstream
 * believed it — including whoever decided a leaked download link was survivable.
 *
 * Making it a genuine distinct check needs a `documents.download` permission
 * row and role grants in the database, not an alias in this table; adding the
 * name here without the grants would deny every download instead. So the alias
 * is gone and the handler now claims only the locks it really has.
 */
const MAP: Record<string, CorePermission> = {
  "customer:read": "customers.read",
  "customer:write": "customers.write",
  "sales:read": "sales.read",
  "sales:write": "sales.write",
  "loan:read": "loans.read",
  "loan:write": "loans.write",
  "document:read": "documents.read",
  "document:review": "documents.verify",
  "admin:read": "analytics.view",
  "admin:write": "users.manage",
  "config:write": "workflows.manage",
  "audit:read": "audit.view",
};

export type Permission = keyof typeof MAP;

function translate(p: string): CorePermission {
  const mapped = MAP[p];
  if (!mapped) throw new CoreAuthError(`Unknown permission: ${p}`, 403);
  return mapped;
}

/** Session shape the ops pages expect, projected from the real session. */
export interface OpsSession {
  memberId: string;
  orgId: string;
  role: "ADMIN" | "SALES_MANAGER" | "LOAN_OFFICER" | "NONE";
  name: string;
  permissions: Set<CorePermission>;
}

function project(s: CoreSession): OpsSession {
  // Display label only. It used to default to SALES_MANAGER for any unknown
  // role, which meant a front-desk account was treated as sales by pages that
  // branched on the label. Now it defaults to the least privileged value and
  // every real decision is made against the permission set.
  const role = s.roles.includes("admin")
    ? "ADMIN"
    : s.roles.includes("loan")
      ? "LOAN_OFFICER"
      : s.permissions.has("sales.write")
        ? "SALES_MANAGER"
        : "NONE";
  return { memberId: s.userId, orgId: s.orgId, role, name: s.fullName, permissions: s.permissions };
}

/**
 * One in-flight roster sync per org. `syncTeamMembers` is itself throttled to
 * 60s, but the throttle is only stamped once the Supabase query returns, so a
 * burst of concurrent requests arriving just after it expires would each start
 * their own query. This collapses them to one.
 */
const rosterSync = new Map<string, Promise<unknown>>();

function kickRosterSync(orgId: string): void {
  if (rosterSync.has(orgId)) return;
  const p = syncTeamMembers(orgId)
    .catch(() => {
      /* keep the last known roster; syncTeamMembers already swallows its own errors */
    })
    .finally(() => {
      rosterSync.delete(orgId);
    });
  rosterSync.set(orgId, p);
  keepAlive(p);
}

export async function authorize(_req: Request, ...required: string[]): Promise<OpsSession> {
  const session = await requirePermission(...required.map(translate));
  // Every ops route that can assign work passes through here, so this is the
  // one place that keeps the roster current for `assign()`. It is kicked off
  // without awaiting: the roster is a mirror of Supabase that is at most 60s
  // stale by design, and blocking every ops request on a remote query to
  // refresh a cache it will probably not even read is pure added latency.
  // Authorisation itself is unchanged — `requirePermission` is still awaited.
  //
  // The one case that must still block is a cold roster: with no members mirrored
  // yet, `assign()` would have nobody to pick and the request would silently
  // leave the work unassigned. So await only when there is nothing to serve.
  const cold = !read().teamMembers.some((m) => m.orgId === session.orgId);
  if (cold) await syncTeamMembers(session.orgId);
  else kickRosterSync(session.orgId);
  return project(session);
}

export async function sessionFromCookies(): Promise<OpsSession | null> {
  const s = await getSession();
  return s ? project(s) : null;
}

export function can(session: OpsSession | null, permission: string): boolean {
  if (!session) return false;
  const mapped = MAP[permission];
  return Boolean(mapped && session.permissions.has(mapped));
}

export function permissionsFor(_role: string): string[] {
  // Permissions come from the database now, not from a hardcoded role table.
  return [];
}

export async function assertCustomerAccess(session: OpsSession, customerId: string): Promise<void> {
  if (session.permissions.has("analytics.view")) return; // managers and admins
  // Customers and who they are assigned to live in this app's own store.
  const db = read();
  const customer = db.customers.find((c) => c.id === customerId);
  if (customer) {
    const officers = db.loanCases.filter((l) => l.customerId === customerId).map((l) => l.assignedOfficerId);
    const mine = [customer.assignedSalesManagerId, customer.assignedLoanOfficerId, ...officers].includes(session.memberId);
    if (customer.orgId === session.orgId && mine) return;
    throw new CoreAuthError("This record is not assigned to you.", 403);
  }
  await coreAssertCustomerAccess(
    { userId: session.memberId, orgId: session.orgId, permissions: session.permissions, email: "", fullName: session.name, roles: [], mustChangePassword: false },
    customerId,
  );
}

/** Async because ownership lives in the database, not in the session. */
export async function canAccessCustomer(session: OpsSession, customerId: string): Promise<boolean> {
  try {
    await assertCustomerAccess(session, customerId);
    return true;
  } catch {
    return false;
  }
}
