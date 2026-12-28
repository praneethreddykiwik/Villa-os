export type ThemeChoice = "light" | "dark" | "system";

/** The cookie the server reads in the root layout to stamp <html data-theme>. */
export const THEME_COOKIE = "glentree-theme";

/** Sent on window after a change, so every control showing the choice agrees. */
export const THEME_EVENT = "themechoice";

/**
 * Apply a theme choice to the live document and remember it.
 *
 * "system" is a real third state, not the default (that is light): it removes the attribute
 * entirely so the prefers-color-scheme query in globals.css decides, and keeps
 * following the OS afterwards — which a two-way toggle cannot do.
 *
 * A cookie rather than localStorage, because the server renders the correct
 * theme into the first response from it. localStorage is only readable after
 * hydration, which is exactly late enough to show a flash of the wrong one.
 */
export function applyTheme(choice: ThemeChoice): void {
  if (choice === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = choice;
  document.cookie = `${THEME_COOKIE}=${choice}; path=/; max-age=31536000; samesite=lax`;
  window.dispatchEvent(new CustomEvent<ThemeChoice>(THEME_EVENT, { detail: choice }));
}

/** Narrow an untrusted cookie value to a choice. Light until somebody picks otherwise. */
export function readThemeChoice(raw: string | undefined): ThemeChoice {
  return raw === "light" || raw === "dark" || raw === "system" ? raw : "light";
}
