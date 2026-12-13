"use client";

import Link from "next/link";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { useGuide } from "@/features/guide/use-guide";

/** Help › Getting started (DEC-419): show the checklist again (on the dashboard) and every tip once more. */
export function GuideControls() {
  const t = useTranslations("guide.help");
  const guide = useGuide();
  const [tipsShown, setTipsShown] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="help-guide-controls">
      <Button variant="outline" render={<Link href="/app" />} nativeButton={false} onClick={() => guide.setChecklistHidden(false)} data-testid="help-show-checklist">
        {t("showChecklist")}
      </Button>
      <Button
        variant="outline"
        onClick={() => {
          guide.resetTips();
          setTipsShown(true);
        }}
        data-testid="help-show-tips"
      >
        {t("showTips")}
      </Button>
      {tipsShown && (
        <p role="status" className="text-muted-foreground">
          {t("tipsShown")}
        </p>
      )}
    </div>
  );
}
