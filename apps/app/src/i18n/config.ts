/** UI locales: English, Serbian in Latin script (review D-08), and `en-XA`, the generated pseudo-locale (accented, ~30 % longer) for layout tests (F15). */
export const LOCALES = ["en", "sr", "en-XA"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "en";

/** The cookie that carries the user's UI language (set from `GET /me` user.locale, FE-005). */
export const LOCALE_COOKIE = "boqlet-locale";

/**
 * Message namespaces: one JSON file per namespace in `messages/<locale>/` (F15). A new namespace is
 * added here and as `messages/en/<name>.json`; modules bring their own (registered later, P36).
 */
export const NAMESPACES = ["common", "shell", "errors", "units", "auth", "orgs", "settings", "account", "projects", "models", "boqs", "questions", "library", "ruleSetEditor", "classificationEditor", "dictionaryEditor", "setup", "notifications", "viewer", "audit", "shares", "admin", "engine", "landing", "legal", "help"] as const;

export function isLocale(value: string | undefined): value is Locale {
  return !!value && (LOCALES as readonly string[]).includes(value);
}

/** The UI locale a language tag asks for (`sr-Latn-RS` -> `sr`), or null when the app has none for it (review D-08). */
export function uiLocaleOf(tag: string | null | undefined): Locale | null {
  if (!tag) return null;
  if (isLocale(tag)) return tag;
  const language = tag.split(/[-_]/)[0]?.toLowerCase();
  return language && isLocale(language) ? language : null;
}
