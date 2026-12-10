"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { CircleHelp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { RailButton, RailLabel, useRail } from "@/components/shell/rail";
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
export function HelpMenu({ rail = false }: { rail?: boolean }) {
  const t = useTranslations("help");
  const contact = useContactHref();
  const { open } = useRail();
  return (
    <DropdownMenu>
      {rail ? (
        // P64: in the side rail, pinned to the bottom.
        <Tooltip content={open ? null : t("menu")} side="right" off={open}>
          <DropdownMenuTrigger render={<RailButton data-testid="help-menu" />}>
            <CircleHelp aria-hidden />
            <RailLabel>{t("menu")}</RailLabel>
          </DropdownMenuTrigger>
        </Tooltip>
      ) : (
        // Review C-56: below 640 px the top bar has no room; the user menu carries these items there (HelpMenuItems).
        <DropdownMenuTrigger render={<Button variant="ghost" className="hidden sm:inline-flex" data-testid="help-menu" />}>{t("menu")}</DropdownMenuTrigger>
      )}
      <DropdownMenuContent align={rail ? "end" : "end"} side={rail ? "right" : "bottom"} className="min-w-48">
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
