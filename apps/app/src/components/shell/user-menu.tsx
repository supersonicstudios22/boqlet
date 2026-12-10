"use client";

import { ThemeMenuItems } from "./theme-switch";
import { HelpMenuItems } from "@/features/help/help-menu";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useQueryClient } from "@tanstack/react-query";
import { useMe } from "@/api/hooks/me";
import { useSession } from "@/auth";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { RailButton, RailLabel, useRail } from "./rail";
import { signOutOfApp } from "@/auth/app-session";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

/** The signed-in user's menu in the top bar. FE-005 adds the account page and the org switcher. */
export function UserMenu({ rail = false }: { rail?: boolean }) {
  const t = useTranslations("shell.user");
  const session = useSession();
  const client = useQueryClient();
  const me = useMe();
  const { open } = useRail();
  if (session.status !== "authenticated") return null;
  // The server's view of the user (GET /me) wins over what the sign-in remembered.
  const name = me.data?.user.name ?? session.name;
  const email = me.data?.user.email ?? session.email;
  const initials = (name ?? email ?? "?")
    .split(/\s+/)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  const avatar = (
    <span className="grid size-5 shrink-0 place-items-center rounded-full bg-muted font-mono text-[9px] font-semibold text-foreground-strong ring-1 ring-border" aria-hidden>
      {initials}
    </span>
  );
  return (
    <DropdownMenu>
      {rail ? (
        // P64: the account in the side rail, pinned to the bottom. P68: a 20 px avatar centred on the 16 px icons' axis
        // (7 + 10 = 9 + 8) and its name where the other labels start (7 + 20 + 10 = 9 + 16 + 12).
        <Tooltip content={open ? null : name} side="right" off={open}>
          <DropdownMenuTrigger render={<RailButton className="gap-2.5 px-[7px]" data-testid="user-menu" />}>
            {avatar}
            <RailLabel data-testid="user-name">{name}</RailLabel>
            <span className="sr-only">{t("menu")}</span>
          </DropdownMenuTrigger>
        </Tooltip>
      ) : (
      <DropdownMenuTrigger render={<Button variant="ghost" data-testid="user-menu" />}>
        <span className="grid size-6 place-items-center rounded-full bg-foreground text-label text-background" aria-hidden>
          {initials}
        </span>
        {/* BUG-109: the name shows from 1024 px, where the bar has room for it (640 to 800 px it pushed the bar past the page). */}
        <span className="sr-only max-w-40 truncate lg:not-sr-only" data-testid="user-name">
          {name}
        </span>
        <span className="sr-only">{t("menu")}</span>
      </DropdownMenuTrigger>
      )}
      <DropdownMenuContent align="end" side={rail ? "right" : "bottom"} className="min-w-56">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="flex flex-col">
            <span>{name}</span>
            <span className="text-muted-foreground">{email}</span>
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        {/* Review C-56: below 640 px the theme switch lives here. */}
        <ThemeMenuItems className="sm:hidden" />
        <DropdownMenuSeparator className="sm:hidden" />
        {/* Review D-11: Help's items, where the top bar has no room for its menu. */}
        <HelpMenuItems className="sm:hidden" />
        <DropdownMenuItem render={<Link href="/account" />} data-testid="account-link">
          {t("account")}
        </DropdownMenuItem>
        {me.data?.user.platformRole === "admin" && (
          <DropdownMenuItem render={<Link href="/admin" />} data-testid="admin-link">
            {t("admin")}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem
          data-testid="sign-out"
          onClick={() => {
            client.clear();
            void signOutOfApp();
          }}
        >
          {t("signOut")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
