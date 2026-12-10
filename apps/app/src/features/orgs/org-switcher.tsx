"use client";

import { CheckIcon, ChevronsUpDownIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useMe } from "@/api/hooks/me";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip } from "@/components/ui/tooltip";
import { RailButton, useRail } from "@/components/shell/rail";
import { rememberOrg, useOrg } from "./org-context";

/** The initials of a name, for the collapsed rail ("Boqlet Pilot Test" → "BP"). */
export function initialsOf(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

/** The org switcher (F01): in the side rail (P64), initials collapsed, the name and ⇕ open. The URL carries the org slug. */
export function OrgSwitcher({ rail = false }: { rail?: boolean }) {
  const t = useTranslations("orgs.switcher");
  const { org } = useOrg();
  const me = useMe();
  const router = useRouter();
  const memberships = me.data?.memberships ?? [];
  const { open } = useRail();
  const trigger = rail ? (
    <Tooltip content={open ? null : org.name} side="right" off={open}>
      {/* Named by its own text, not an aria-label: the initials are visible text, which an aria-label would have to
          contain (axe label-content-name-mismatch). */}
      <DropdownMenuTrigger render={<RailButton className="border border-border technical:bg-control" data-testid="org-switcher" />}>
        <span aria-hidden className="grid size-4 shrink-0 place-items-center font-mono text-[10px] font-semibold text-link">
          {initialsOf(org.name)}
        </span>
        {open && (
          <span aria-hidden className="min-w-0 flex-1 truncate text-foreground">
            {org.name}
          </span>
        )}
        <span className="sr-only">{t("trigger", { name: org.name })}</span>
        {open && <ChevronsUpDownIcon className="ml-auto" aria-hidden />}
      </DropdownMenuTrigger>
    </Tooltip>
  ) : (
    <DropdownMenuTrigger render={<Button variant="ghost" data-testid="org-switcher" aria-label={t("trigger", { name: org.name })} />}>
      {/* Review C-56: below 640 px the top bar keeps the switcher, not the name (the button's label names it). */}
      <span className="hidden max-w-28 truncate sm:inline md:max-w-48">{org.name}</span>
      <ChevronsUpDownIcon className="text-muted-foreground" aria-hidden />
    </DropdownMenuTrigger>
  );
  return (
    <DropdownMenu>
      {trigger}
      <DropdownMenuContent align="start" side={rail ? "right" : "bottom"} className="min-w-56">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="label-caps">{t("label")}</DropdownMenuLabel>
          {memberships.map((m) => (
            <DropdownMenuItem
              key={m.org.id}
              data-testid={`switch-org-${m.org.slug}`}
              onClick={() => {
                rememberOrg(m.org.slug);
                router.push(`/${m.org.slug}`);
              }}
            >
              <span className="flex-1 truncate">{m.org.name}</span>
              {m.org.id === org.id && <CheckIcon aria-label={t("current")} />}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem render={<Link href="/onboarding" />}>{t("create")}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
