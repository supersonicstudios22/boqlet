"use client";

import { Suspense } from "react";
import { useTranslations } from "next-intl";
import { SsoCallback } from "@/auth/sso-callback";
import { usePageTitle } from "@/lib/page-title";

/** Review D-51: back from the organisation's identity provider; the sign-in completes here. */
export default function SsoCallbackPage() {
  usePageTitle(1, useTranslations("auth.sso")("title"));
  return (
    <Suspense>
      <SsoCallback />
    </Suspense>
  );
}
