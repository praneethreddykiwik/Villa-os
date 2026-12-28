import { ThemeSwitch } from "@/components/theme-switch";

/**
 * The signed-out shell.
 *
 * Deliberately its own route group, sharing nothing with `(app)`. The sign-in
 * form previously lived inside the application layout, which meant it rendered
 * with the full navigation sidebar behind it — advertising every screen in the
 * product to someone who had not yet proved who they were, and, once the page
 * guard was added, redirecting to itself forever.
 *
 * A layout with no navigation cannot leak navigation.
 */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="auth-stage flex min-h-screen flex-col">
      {/* Decorative only: hidden from assistive technology, and both layers are
          driven entirely by CSS so they cost no JavaScript on the one route
          where the visitor is waiting to get in. */}
      <div className="auth-aurora" aria-hidden="true">
        <i />
      </div>
      <div className="auth-grid" aria-hidden="true" />
      <ThemeSwitch className="absolute right-4 top-4 z-10 grid h-11 w-11 place-items-center rounded-xl border border-ink-700 bg-ink-900 text-mist-300 transition-colors hover:border-ink-600 hover:text-mist-100 sm:right-6 sm:top-6" />
      {children}
    </div>
  );
}
