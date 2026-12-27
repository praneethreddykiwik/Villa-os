import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { NoAccess } from "@/components/ops/no-access";
import { requiredPermissionFor } from "./page-access";
import { getSession, hasPermission } from "./session";

/**
 * The first line of every page: `const refused = await refusal(); if (refused) return refused;`
 *
 * The layout's gate decides what is drawn, not what is sent. The framework runs
 * the page beside the layout, so a page the layout hides has still loaded its
 * customers and put them in the response, where "View source" shows them. Moving
 * between screens does not re-run the layout at all. So the page itself has to
 * stop before it loads anything. tests/page-gate.test.ts fails if one does not.
 */
export async function refusal(): Promise<React.ReactElement | null> {
  const pathname = (await headers()).get("x-pathname") ?? "";
  const session = await getSession();
  if (!session || session.mustChangePassword) redirect(`/signin?next=${encodeURIComponent(pathname)}`);
  const required = requiredPermissionFor(pathname);
  if (required === "allow" || (required !== null && hasPermission(session, required))) return null;
  return <NoAccess pathname={pathname} required={required} roles={session.roles} />;
}
