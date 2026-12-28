import { PRODUCT_NAME } from "@/lib/product";
import type { Metadata } from "next";
import { Geist } from "next/font/google";
import { cookies } from "next/headers";
import { readThemeChoice, THEME_COOKIE } from "@/lib/theme";
import "./globals.css";

const appFont = Geist({ subsets: ["latin"], variable: "--font-app", display: "swap" });

export const metadata: Metadata = {
  title: PRODUCT_NAME,
  description: "Every villa buyer, from first message to registration.",
};

/**
 * The theme is stamped onto <html> on the server from a cookie.
 *
 * The previous approach ran an inline script before paint. That worked, but it
 * required allowing an inline script in the Content-Security-Policy and it
 * produced a hydration mismatch once the nonce was added, because React strips
 * the nonce attribute client-side. Reading a cookie server-side removes the
 * script, the nonce problem and the flash of the wrong theme in one go.
 *
 * Light unless somebody chose otherwise. "system" is represented by the absence of the attribute, and resolved by a
 * prefers-color-scheme media query in globals.css.
 */
export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const choice = readThemeChoice((await cookies()).get(THEME_COOKIE)?.value);
  const explicit = choice === "system" ? undefined : choice;

  return (
    <html lang="en" className={appFont.variable} {...(explicit ? { "data-theme": explicit } : {})} suppressHydrationWarning>
      <body className="min-h-screen bg-ink-950">{children}</body>
    </html>
  );
}
