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
      <DropdownMenuTrigger render={<Button variant="ghost" data-testid="help-menu" />}>{t("menu")}</DropdownMenuTrigger>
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
