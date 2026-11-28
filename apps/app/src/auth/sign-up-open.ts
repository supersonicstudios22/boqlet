"use client";

import { useEffect, useState } from "react";
import { API_BASE_URL } from "@/config";

/**
 * Whether public sign-up is open (`GET /auth/sign-up`, P57); null while asking, false when it can't be read
 * (a provider without the endpoint, or no API). Used by the sign-in and sign-up pages and the landing page.
 */
export function useSignUpOpen(): boolean | null {
  const [open, setOpen] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    fetch(`${API_BASE_URL}/auth/sign-up`, { credentials: "same-origin", cache: "no-store" })
      .then(async (r) => (r.ok ? ((await r.json()) as { open: boolean }).open : false))
      .catch(() => false)
      .then((value) => live && setOpen(value));
    return () => {
      live = false;
    };
  }, []);
  return open;
}
