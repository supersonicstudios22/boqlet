"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { useAdminUpdateSettings, type OpsLink } from "@/api/hooks/admin";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Panel } from "@/components/ui/panel";
import { ReasonDialog } from "./reason-dialog";

export const MAX_OPS_LINKS = 10;

/** A named absolute http(s) address, as the API accepts. */
export function validOpsLink(link: OpsLink): boolean {
  const label = link.label.trim();
  const url = link.url.trim();
  if (!label || label.length > 60 || !url || /\s/.test(url)) return false;
  try {
    const parsed = new URL(url);
    return (parsed.protocol === "http:" || parsed.protocol === "https:") && parsed.hostname !== "";
  } catch {
    return false;
  }
}

/**
 * Review D-57: the ops dashboards (logs, metrics, the status page) as named links in the platform settings; the health
 * page shows them. Saved with a reason, like every platform setting.
 */
export function OpsLinksForm({ saved }: { saved: OpsLink[] }) {
  const t = useTranslations("admin.settings.opsLinks");
  const tc = useTranslations("common");
  const update = useAdminUpdateSettings();
  const [links, setLinks] = useState<OpsLink[]>(saved);
  const set = (index: number, patch: Partial<OpsLink>) => setLinks((all) => all.map((l, i) => (i === index ? { ...l, ...patch } : l)));
  const trimmed = links.map((l) => ({ label: l.label.trim(), url: l.url.trim() }));
  const valid = trimmed.every(validOpsLink) && trimmed.length <= MAX_OPS_LINKS;
  const changed = JSON.stringify(trimmed) !== JSON.stringify(saved);
  return (
    // The health page links here (`#ops-links`); the panel takes no id, so its wrapper holds it.
    <div id="ops-links" className="scroll-mt-4">
    <Panel title={t("title")} bodyClassName="flex max-w-2xl flex-col gap-3" data-testid="ops-links">
      <p className="max-w-prose text-muted-foreground">{t("intro")}</p>
      {links.map((link, i) => (
        <div key={i} className="flex flex-wrap items-end gap-2" data-testid="ops-link-row">
          <label className="flex flex-col gap-1">
            <span className="label-caps text-muted-foreground">{t("label")}</span>
            <Input className="w-48" maxLength={60} value={link.label} onChange={(e) => set(i, { label: e.target.value })} data-testid="ops-link-label" />
          </label>
          <label className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="label-caps text-muted-foreground">{t("url")}</span>
            <Input type="url" maxLength={2000} value={link.url} onChange={(e) => set(i, { url: e.target.value })} data-testid="ops-link-url" />
          </label>
          <Button variant="outline" onClick={() => setLinks((all) => all.filter((_, j) => j !== i))} data-testid="ops-link-remove">
            {t("remove", { label: link.label.trim() || String(i + 1) })}
          </Button>
        </div>
      ))}
      {!valid && <p id="ops-links-invalid" className="text-error" role="alert">{t("invalid")}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="outline"
          disabled={links.length >= MAX_OPS_LINKS}
          onClick={() => setLinks((all) => [...all, { label: "", url: "" }])}
          data-testid="ops-link-add"
        >
          {t("add")}
        </Button>
        {links.length >= MAX_OPS_LINKS && <span className="text-muted-foreground">{t("max", { max: MAX_OPS_LINKS })}</span>}
      </div>
      {/* P64: one primary per page (the settings' Save); this panel's save is secondary. */}
      <ReasonDialog
        testId="ops-links-save"
        trigger={
          <Button variant="outline" disabled={!changed || !valid} reason={valid && tc("noChanges")} aria-describedby={valid ? undefined : "ops-links-invalid"} reasonClassName="self-start" data-testid="ops-links-save">
            {t("save")}
          </Button>
        }
        title={t("save")}
        submit={t("save")}
        canSubmit={changed && valid}
        onSubmit={async (reason) => {
          await update.mutateAsync({ opsLinks: trimmed, reason });
          toast.success(t("saved"));
        }}
      />
    </Panel>
    </div>
  );
}
