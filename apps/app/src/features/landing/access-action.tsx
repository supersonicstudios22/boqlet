"use client";

import { useTranslations } from "next-intl";
import { useSignUpOpen } from "@/auth/sign-up-open";
import { buttonVariants } from "@/components/ui/button";
import { APP_NAME } from "@/config";
import { cn } from "@/lib/utils";
import styles from "./landing.module.css";

/**
 * The landing page's closing action, worded for what a visitor can do now (review L-01). While public sign-up
 * is open (P57): create an account, by email link. While it is closed, or can't be read, and on the server or
 * without JavaScript: accounts are by invitation, so the action is signing in with the invitation. The page
 * never promises a sign-up that isn't there.
 */
export function AccessAction() {
  const t = useTranslations("landing.access");
  const open = useSignUpOpen() === true;
  return (
    <>
      <p className={cn(styles.lead, "max-w-[54ch]")} data-testid="landing-access-body">
        {t(open ? "openBody" : "closedBody", { appName: APP_NAME })}
      </p>
      {/* A full page load, not a client navigation: the app's pages need the whole catalogue, which the site's root
          layout doesn't send (app/layout.tsx). */}
      <a
        href={open ? "/sign-up" : "/sign-in"}
        className={cn(buttonVariants(), "h-[52px] px-[26px] text-[15px]")}
        data-testid="landing-access"
      >
        {t(open ? "openAction" : "closedAction")}
      </a>
    </>
  );
}
