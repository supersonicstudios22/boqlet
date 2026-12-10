"use client";

import Link from "next/link";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { api } from "@/api/client";
import { releaseTwoStepHold } from "@/api/two-step-hold";
import { safeReturnTo } from "@/auth/AuthAdapter";
import { noticeRowClass } from "@/components/ui/notice";

/**
 * QA BUG-015: the notice over the account page of someone whose organisation requires two-step sign-in while their
 * account has none: why they are here and where to turn it on; once it is on, the way back to what they opened.
 * It reads the same `/me/mfa` answer as the section below.
 */
export function TwoStepHold() {
  const t = useTranslations("account.twoStepHold");
  const client = useQueryClient();
  // Rendered in the browser only (the hold is a refusal seen there): the address is read once, without a Suspense boundary.
  const [returnTo] = useState(() => safeReturnTo(typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("returnTo")));
  const status = useQuery({ queryKey: ["me", "mfa"], queryFn: async () => (await api.GET("/me/mfa")).data! });
  const on = status.data?.enabled === true;
  return (
    <div role="status" className={noticeRowClass("warning")} data-testid="two-step-hold" data-on={on}>
      <p>{on ? t("done") : t("required")}</p>
      {on ? (
        <Link
          href={returnTo}
          className="self-start text-link underline underline-offset-2"
          onClick={() => {
            // The refusals are over: everything is asked again.
            releaseTwoStepHold();
            void client.invalidateQueries();
          }}
          data-testid="two-step-hold-continue"
        >
          {t("continue")}
        </Link>
      ) : (
        <a href="#two-step" className="self-start text-link underline underline-offset-2" data-testid="two-step-hold-link">
          {t("link")}
        </a>
      )}
    </div>
  );
}
