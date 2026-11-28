"use client";

import { useTranslations } from "next-intl";
import { DimensionRule } from "@/components/dimension-rule";
import { Poster } from "@/components/poster";

export const WIZARD_STEPS = ["measure", "items", "names", "review"] as const;
export type WizardStep = (typeof WIZARD_STEPS)[number];

/**
 * The wizard in the poster language (review C-37, design-guidelines.md "The poster language"): a
 * "NO. 01 — HOW YOU MEASURE" label, the step's title in display type, one shape composition per step,
 * and the one progress model: a dimension line that draws as the steps (and step 1's screens) are
 * done. The step names under it are its ticks and stay links, so a step can be revisited.
 */
export function WizardHeader({ step, screen, onStep }: { step: WizardStep; screen?: { n: number; of: number }; onStep: (s: WizardStep) => void }) {
  const t = useTranslations("setup");
  const index = WIZARD_STEPS.indexOf(step);
  const fraction = screen && screen.of > 0 ? (screen.n - 1) / screen.of : 0;
  const progress = (index + fraction) / WIZARD_STEPS.length;
  const label = screen
    ? t("poster.progressScreens", { n: index + 1, of: WIZARD_STEPS.length, screen: screen.n, screens: screen.of })
    : t("poster.progress", { n: index + 1, of: WIZARD_STEPS.length });
  return (
    <header className="grid grid-cols-1 items-end gap-6 md:grid-cols-[minmax(0,1fr)_120px]" data-testid="wizard-header">
      <div className="flex min-w-0 flex-col gap-3">
        <p className="label-caps text-muted-foreground" data-testid="wizard-step-label">
          {t("poster.label", { n: String(index + 1).padStart(2, "0"), step: t(`stepNames.${step}`).toUpperCase() })}
        </p>
        <h1 className="display text-display-sm">{t(`poster.titles.${step}`)}</h1>
        <div className="flex flex-col gap-2">
          <div data-testid="wizard-progress" aria-live="polite">
            <DimensionRule progress={progress} label={label} />
          </div>
          <nav aria-label={t("steps")} className="grid grid-cols-4 gap-2">
            {WIZARD_STEPS.map((s, i) => (
              <button
                key={s}
                type="button"
                onClick={() => onStep(s)}
                aria-current={s === step ? "step" : undefined}
                className={i <= index ? "text-left text-foreground hover:underline" : "text-left text-muted-foreground hover:underline"}
                data-testid={`setup-step-${s}`}
              >
                {t(`stepNames.${s}`)}
              </button>
            ))}
          </nav>
        </div>
      </div>
      {/* Four steps, three compositions: the fourth is the first mirrored, so every step has its own. */}
      <Poster variant={index} className={index === 3 ? "hidden w-full -scale-x-100 md:grid" : "hidden w-full md:grid"} />
    </header>
  );
}
