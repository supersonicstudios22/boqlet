"use client";

import { MoonIcon, SunIcon } from "lucide-react";
import { useTheme } from "next-themes";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { RailButton, RailLabel, useRail } from "./rail";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

const THEMES = ["light", "dark", "system"] as const;

export function ThemeSwitch({ rail = false }: { rail?: boolean }) {
  const t = useTranslations("shell.theme");
  const { theme, setTheme } = useTheme();
  const { open } = useRail();
  return (
    <DropdownMenu>
      {rail ? (
        // P64: in the side rail; the label names the theme in use.
        <Tooltip content={open ? null : t("label")} side="right" off={open}>
          {/* The name holds the theme's word too, the trigger's text (axe label-content-name-mismatch). */}
          <DropdownMenuTrigger render={<RailButton aria-label={t("current", { value: t(theme === "light" || theme === "dark" ? theme : "system") })} data-testid="theme-switch" />}>
            <SunIcon className="dark:hidden" aria-hidden />
            <MoonIcon className="hidden dark:block" aria-hidden />
            <RailLabel>{t(theme === "light" || theme === "dark" ? theme : "system")}</RailLabel>
          </DropdownMenuTrigger>
        </Tooltip>
      ) : (
        <DropdownMenuTrigger render={<Button variant="ghost" size="icon" className="hidden sm:inline-flex" aria-label={t("label")} data-testid="theme-switch" />}>
          <SunIcon className="dark:hidden" aria-hidden />
          <MoonIcon className="hidden dark:block" aria-hidden />
        </DropdownMenuTrigger>
      )}
      <DropdownMenuContent align="end" side={rail ? "right" : "bottom"} className="min-w-48">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="label-caps">{t("label")}</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={theme ?? "system"} onValueChange={(value) => setTheme(String(value))}>
            {THEMES.map((value) => (
              <DropdownMenuRadioItem key={value} value={value} data-testid={`theme-${value}`}>
                {t(value)}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The theme choice inside another menu (the user menu below 640 px, review C-56). */
export function ThemeMenuItems({ className }: { className?: string }) {
  const t = useTranslations("shell.theme");
  const { theme, setTheme } = useTheme();
  return (
    <DropdownMenuGroup className={className}>
      <DropdownMenuLabel className="label-caps">{t("label")}</DropdownMenuLabel>
      <DropdownMenuRadioGroup value={theme ?? "system"} onValueChange={(value) => setTheme(String(value))}>
        {THEMES.map((value) => (
          <DropdownMenuRadioItem key={value} value={value} data-testid={`menu-theme-${value}`}>
            {t(value)}
          </DropdownMenuRadioItem>
        ))}
      </DropdownMenuRadioGroup>
    </DropdownMenuGroup>
  );
}
