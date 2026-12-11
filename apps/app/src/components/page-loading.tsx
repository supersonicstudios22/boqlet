"use client";

import { useTranslations } from "next-intl";
import { LoadingMark } from "@/components/shell/logo";
import { cn } from "@/lib/utils";

/**
 * A whole page waiting for its first data (the auth gate, the account pages' shell): the logo's loading mark,
 * centred. It fades in after 200 ms, so an instant load shows nothing; screen readers hear "Loading…".
 */
export function PageLoading({ className }: { className?: string }) {
  const t = useTranslations("common");
  return (
    <div
      role="status"
      aria-busy="true"
      data-testid="page-loading"
      className={cn("grid min-h-dvh place-items-center", className)}
    >
      <span className="animate-in fade-in fill-mode-both delay-200 duration-300 motion-reduce:animate-none">
        <LoadingMark decorative className="size-8" />
      </span>
      <span className="sr-only">{t("loading")}</span>
    </div>
  );
}
