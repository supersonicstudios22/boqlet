"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useMe } from "@/api/hooks/me";
import { LOCALE_COOKIE, uiLocaleOf } from "./config";

/** The language cookie's value, or null without one. */
export function localeCookie(cookie: string): string | null {
  const found = cookie.split(";").map((c) => c.trim()).find((c) => c.startsWith(`${LOCALE_COOKIE}=`));
  return found ? decodeURIComponent(found.slice(LOCALE_COOKIE.length + 1)) : null;
}

/**
 * Review D-08: the UI language follows the account. A browser without the language cookie (a new device, a
 * first sign-in) takes the account's language from `GET /me` once and reloads its messages; a cookie that is
 * already there wins (the account page writes both, and layout tests pin `en-XA`).
 */
export function LocaleSync() {
  const me = useMe();
  const router = useRouter();
  const locale = uiLocaleOf(me.data?.user.locale);
  useEffect(() => {
    if (!locale || localeCookie(document.cookie) !== null) return;
    document.cookie = `${LOCALE_COOKIE}=${encodeURIComponent(locale)}; path=/; max-age=31536000; samesite=lax`;
    if (locale !== uiLocaleOf(document.documentElement.lang)) router.refresh();
  }, [locale, router]);
  return null;
}
