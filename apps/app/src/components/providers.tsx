"use client";

import { TooltipProvider } from "@/components/ui/tooltip";
import { useEffect, useState, type ReactNode } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { registerGlobalErrorHandler } from "@/api/global-errors";
import { makeQueryClient } from "@/api/query-client";
import { holdForTwoStep, twoStepHoldUrl } from "@/api/two-step-hold";
import { LimitDialog } from "@/components/errors/limit-dialog";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { Toaster } from "@/components/ui/sonner";

/** Providers of the signed-in app: the query cache, toasts, and the global error handlers. */
export function AppProviders({ children }: { children: ReactNode }) {
  const [client] = useState(makeQueryClient);
  const t = useTranslations("errors");
  const tc = useTranslations("common");
  const message = useErrorMessage();
  const router = useRouter();

  useEffect(() => {
    const offs = [
      registerGlobalErrorHandler("conflict", () => toast(t("conflict"))),
      registerGlobalErrorHandler("failed", (error) => toast.error(message(error))),
      // QA BUG-015: held at two-step sign-in: on to the account page, which then shows only what turns it on.
      registerGlobalErrorHandler("twoStepRequired", () => {
        holdForTwoStep();
        const { pathname, search } = window.location;
        if (pathname !== "/account") router.replace(twoStepHoldUrl(pathname + search));
      }),
    ];
    return () => offs.forEach((off) => off());
  }, [t, message, router]);

  return (
    <QueryClientProvider client={client}>
      <TooltipProvider>{children}</TooltipProvider>
      <LimitDialog />
      <Toaster position="bottom-right" containerAriaLabel={tc("toasts")} />
    </QueryClientProvider>
  );
}
