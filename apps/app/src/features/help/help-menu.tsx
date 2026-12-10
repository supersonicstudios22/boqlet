"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

/** The support form (review D-57), told which page the person was on. */
export function useContactHref() {
  const pathname = usePathname();
  return pathname && pathname !== "/help/contact" ? `/help/contact?from=${encodeURIComponent(pathname)}` : "/help/contact";
}

/** Help in the top bar of every app page (review D-11): the guide, how boqlet measures, and support (the form, D-57). */
export function HelpMenu() {
  const t = useTranslations("help");
  const contact = useContactHref();
  return (
    <DropdownMenu>
      {/* Review C-56: below 640 px the top bar has no room; the user menu carries these items there (HelpMenuItems). */}
      <DropdownMenuTrigger render={<Button variant="ghost" className="hidden sm:inline-flex" data-testid="help-menu" />}>{t("menu")}</DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem render={<Link href="/help" />} data-testid="help-guide">{t("guide")}</DropdownMenuItem>
        <DropdownMenuItem render={<Link href="/help/measuring" />} data-testid="help-measuring">{t("measuring")}</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem render={<Link href={contact} />} data-testid="help-contact">{t("contact")}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The help items inside another menu (the user menu below 640 px, review C-56). */
export function HelpMenuItems({ className }: { className?: string }) {
  const t = useTranslations("help");
  const contact = useContactHref();
  return (
    <>
      <DropdownMenuItem className={className} render={<Link href="/help" />}>{t("guide")}</DropdownMenuItem>
      <DropdownMenuItem className={className} render={<Link href="/help/measuring" />}>{t("measuring")}</DropdownMenuItem>
      <DropdownMenuItem className={className} render={<Link href={contact} />}>{t("contact")}</DropdownMenuItem>
      <DropdownMenuSeparator className={className} />
    </>
  );
}
