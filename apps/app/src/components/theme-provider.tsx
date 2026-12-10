"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { ThemeProvider as NextThemes } from "next-themes";
import { isSignedOutRoute } from "@/lib/signed-out-routes";

/**
 * Light by default; dark when the OS asks for it, or when the user switches (design.md). The signed-out pages
 * (landing, sign-in, legal, share links) are always light (P66): the theme is forced there, before paint, without
 * touching the saved choice, which applies again on the way into the app.
 */
export function ThemeProvider({ children, nonce }: { children: ReactNode; nonce?: string }) {
  const forcedTheme = isSignedOutRoute(usePathname()) ? "light" : undefined;
  // `nonce`: the page's Content-Security-Policy nonce, for the inline script that sets the theme before paint.
  return (
    <NextThemes
      attribute="class"
      defaultTheme="system"
      enableSystem
      disableTransitionOnChange
      storageKey="boqlet-theme"
      forcedTheme={forcedTheme}
      nonce={nonce}
    >
      {children}
    </NextThemes>
  );
}
