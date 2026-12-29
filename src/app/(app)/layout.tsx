import { read } from "@/lib/db";
import { hasSampleData } from "@/lib/sample";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { getSession, hasPermission } from "@/lib/auth/session";
import { requiredPermissionFor } from "@/lib/auth/page-access";
import { Sidebar } from "@/components/shell";
import { NoAccess } from "@/components/ops/no-access";
import { QuickSettings } from "@/components/quick-settings";
import { readThemeChoice, THEME_COOKIE } from "@/lib/theme";
import { keepAlive } from "@/lib/background";
import { hydrate } from "@/lib/durable";
import { hasDuePosts, runTick } from "@/lib/engine/publisher";
import { DRIVER } from "@/lib/platforms/types";

/**
 * App shell and the single page-level authorization gate.
 *
 * Enforcing here rather than per-page means a newly added screen is protected
 * by default: an unmapped path is denied, so forgetting to add a rule fails
 * closed instead of exposing data.
 */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const pathname = (await headers()).get("x-pathname") ?? "/";
  const required = requiredPermissionFor(pathname);
  const session = await getSession();

  if (!session) redirect(`/signin?next=${encodeURIComponent(pathname)}`);

  // A temporary password is a credential an administrator has seen. Enforcing
  // the change here rather than only on the sign-in screen closes the gap where
  // someone signs in with it and then simply navigates somewhere else.
  if (session.mustChangePassword) redirect(`/signin?next=${encodeURIComponent(pathname)}`);

  let allowed = true;
  if (required === null) allowed = false;
  else if (required !== "allow") allowed = hasPermission(session, required);

  // A second clock. If the scheduled job is late or missing, anyone using the
  // dashboard sets off whatever is due, after their page has been sent.
  if (DRIVER === "live") {
    keepAlive(hydrate().then(async () => { if (hasDuePosts()) await runTick(); }));
  }

  // Said once, above every page, for as long as any of it is in the store.
  await hydrate();
  const sample = hasSampleData(read());

  // The navigation only offers what this person can actually open, so nobody is
  // invited into a door that is locked.
  const permissions = [...session.permissions];

  // Read here rather than letting the control discover it after hydration, so
  // the lit option is correct in the first paint instead of jumping.
  const initialTheme = readThemeChoice((await cookies()).get(THEME_COOKIE)?.value);

  return (
    <div className="app-ambient flex min-h-screen">
      <div className="app-ambient-glow" aria-hidden="true" />
      {/* No Suspense boundary: this layout is always rendered per request, so
          one buys nothing, and an extra boundary beside <main> made the browser
          occasionally throw the page away and draw it again. */}
      <Sidebar
        counts={{}}
        permissions={permissions}
        sessionInfo={{ name: session.fullName, email: session.email, role: session.roles[0] }}
      />
      {/* pt-16 below lg clears the fixed drawer opener, which would otherwise
          sit on top of the first heading on every page. */}
      <main className="min-w-0 flex-1 pb-24 pt-16 lg:pb-12 lg:pt-0">
        {sample && (
          <p className="border-b border-ink-700/70 bg-brand-500/8 px-4 py-1.5 text-center text-[12px] text-mist-200">
            Sample data is showing. Names marked (Sample) and social, ad and review figures are examples, not real results.
          </p>
        )}
        {allowed ? children : <NoAccess pathname={pathname} required={required} roles={session.roles} />}
      </main>
      {/* Outside <main> and owned by the layout, so it is reachable on every
          screen and for every role — including the no-access branch above,
          where signing out is the only useful thing left to do. */}
      <QuickSettings
        initialTheme={initialTheme}
        person={{ name: session.fullName, email: session.email, role: session.roles[0] }}
      />
    </div>
  );
}
