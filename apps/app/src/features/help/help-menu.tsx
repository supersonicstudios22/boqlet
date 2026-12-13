"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { CircleHelp } from "lucide-react";
import { Tooltip } from "@/components/ui/tooltip";
import { RailButton, RailLabel, useRail } from "@/components/shell/rail";
import { openShortcuts } from "@/components/shell/shortcuts";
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

/** Help in the side rail of every app page (review D-11, P64): the guide, How do I… and Getting started (DEC-419), how boqlet measures, the keyboard shortcuts (P71), and support (the form, D-57). */
export function HelpMenu() {
  const t = useTranslations("help");
  const ts = useTranslations("shell.shortcuts");
  const contact = useContactHref();
  const { open } = useRail();
  return (
    <DropdownMenu>
      {/* P64: in the side rail, pinned to the bottom. */}
      <Tooltip content={open ? null : t("menu")} side="right" off={open}>
        <DropdownMenuTrigger render={<RailButton data-testid="help-menu" />}>
          <CircleHelp aria-hidden />
          <RailLabel>{t("menu")}</RailLabel>
        </DropdownMenuTrigger>
      </Tooltip>
      <DropdownMenuContent align="end" side="right" className="min-w-48">
        <DropdownMenuItem render={<Link href="/help" />} data-testid="help-guide">{t("guide")}</DropdownMenuItem>
        <DropdownMenuItem render={<Link href="/help/how-to" />} data-testid="help-how-to">{t("howTo")}</DropdownMenuItem>
        <DropdownMenuItem render={<Link href="/help/measuring" />} data-testid="help-measuring">{t("measuring")}</DropdownMenuItem>
        <DropdownMenuItem render={<Link href="/help#gettingStarted" />} data-testid="help-getting-started">{t("gettingStarted")}</DropdownMenuItem>
        <DropdownMenuItem onClick={openShortcuts} data-testid="help-shortcuts">{ts("open")}</DropdownMenuItem>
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
      <DropdownMenuItem className={className} render={<Link href="/help/how-to" />}>{t("howTo")}</DropdownMenuItem>
      <DropdownMenuItem className={className} render={<Link href="/help/measuring" />}>{t("measuring")}</DropdownMenuItem>
      <DropdownMenuItem className={className} render={<Link href={contact} />}>{t("contact")}</DropdownMenuItem>
      <DropdownMenuSeparator className={className} />
    </>
  );
}
