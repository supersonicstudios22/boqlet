import type { ReactNode } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { APP_NAME } from "@/config";
import { cn } from "@/lib/utils";
import { PublicFooterLinks } from "@/features/help/support";
import { Wordmark } from "./logo";
import styles from "./auth-card.module.css";

/**
 * The sign-in pages (sign-in, sign-up, password reset, invitations, the takeover question, the SSO return): one
 * card on the grey page over a drafting grid and a soft glow (P68), the still wordmark above it and the terms, privacy and support links below (P66,
 * replacing P58's split with a poster). The pages render their own `<main>` inside the card.
 */
export function AuthCard({ children }: { children: ReactNode }) {
  const t = useTranslations("auth.card");
  return (
    <div className={cn(styles.page, "drafting-grid flex min-h-dvh flex-col items-center bg-mk-subtle px-4 py-10 sm:px-6 sm:py-16")}>
      <div className="flex w-full max-w-[400px] flex-1 flex-col justify-center gap-8">
        <Link href="/" aria-label={t("home", { appName: APP_NAME })} className="self-center">
          <Wordmark className="text-[28px]" />
        </Link>
        <div className={styles.card}>{children}</div>
        {/* Reviews D-10, D-11: the terms, the privacy notice and the support address from every sign-in page. */}
        <div className="flex justify-center">
          <PublicFooterLinks />
        </div>
      </div>
    </div>
  );
}
