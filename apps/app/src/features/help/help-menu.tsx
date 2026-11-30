"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useSupportEmail } from "./support";

/** Help in the top bar of every app page (review D-11): the guide, how boqlet measures, and support. */
export function HelpMenu() {
  const t = useTranslations("help");
  const email = useSupportEmail().data;
  return (
    <DropdownMenu>
      {/* Review C-56: below 640 px the top bar has no room; the user menu carries these items there (HelpMenuItems). */}
      <DropdownMenuTrigger render={<Button variant="ghost" className="hidden sm:inline-flex" data-testid="help-menu" />}>{t("menu")}</DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem render={<Link href="/help" />} data-testid="help-guide">{t("guide")}</DropdownMenuItem>
        <DropdownMenuItem render={<Link href="/help/measuring" />} data-testid="help-measuring">{t("measuring")}</DropdownMenuItem>
        <DropdownMenuSeparator />
        {email ? (
          <DropdownMenuItem render={<a href={`mailto:${email}`} />} data-testid="help-contact">{t("contact")}</DropdownMenuItem>
        ) : (
          <DropdownMenuItem disabled data-testid="help-contact">{t("contactNone")}</DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The help items inside another menu (the user menu below 640 px, review C-56). */
export function HelpMenuItems({ className }: { className?: string }) {
  const t = useTranslations("help");
  const email = useSupportEmail().data;
  return (
    <>
      <DropdownMenuItem className={className} render={<Link href="/help" />}>{t("guide")}</DropdownMenuItem>
      <DropdownMenuItem className={className} render={<Link href="/help/measuring" />}>{t("measuring")}</DropdownMenuItem>
      {email && <DropdownMenuItem className={className} render={<a href={`mailto:${email}`} />}>{t("contact")}</DropdownMenuItem>}
      <DropdownMenuSeparator className={className} />
    </>
  );
}
