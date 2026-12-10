"use client";

import { useTranslations } from "next-intl";
import type { Preset } from "@/api/hooks/library";
import type { CatalogueEntry } from "@/api/hooks/boqs";
import { Button } from "@/components/ui/button";

/** The system's language seeds are the dictionaries `seed-<language>` (review D-06): Dutch names, German names, … */
const SEED = /^seed-([a-z]{2,3})$/;

export interface MissingSeeds {
  /** The seed of the project's language, when there is one and it isn't chosen. */
  own?: Preset;
  /** The other languages' seeds that aren't chosen. */
  others: Preset[];
}

/**
 * Review E-36 (N-75): the system language seeds a set of dictionaries leaves out. Only a new project gets the seed of
 * its locale's language (DEC-193); a project made before, or one whose names are in another language, has none, so
 * the BoQ setup and the name questions say which seeds exist. The names' own language isn't guessed here (the
 * engine would be the place): every seed not chosen is named, the project's language first.
 */
export function missingSeeds(list: readonly Preset[], chosen: readonly string[], byVersion: ReadonlyMap<string, CatalogueEntry>, locale: string | undefined): MissingSeeds {
  const chosenPresets = new Set(chosen.map((id) => byVersion.get(id)?.preset.id).filter(Boolean));
  const seeds = list.filter((p) => p.kind === "dictionary" && p.layer === "system" && !p.archived && SEED.test(p.slug) && p.latestPublishedVersion && !chosenPresets.has(p.id));
  const language = (locale ?? "").split(/[-_]/)[0]?.toLowerCase();
  const own = language ? seeds.find((p) => p.slug === `seed-${language}`) : undefined;
  return { own, others: seeds.filter((p) => p !== own).sort((a, b) => a.name.localeCompare(b.name)) };
}

/**
 * The hint under a dictionary picker (BoQ setup) or above the name questions: the project's language seed with
 * "Add" where the person may change the inputs, and the other seeds by name.
 */
export function SeedHint({ seeds, onAdd, testId = "seed-hint" }: { seeds: MissingSeeds; onAdd?: (versionId: string) => void; testId?: string }) {
  const t = useTranslations("library.seeds");
  if (!seeds.own && seeds.others.length === 0) return null;
  return (
    <div className="flex max-w-2xl flex-col gap-1 text-muted-foreground" data-testid={testId}>
      {seeds.own && (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1" data-testid={`${testId}-own`}>
          <span>{t("own", { name: seeds.own.name })}</span>
          {onAdd && seeds.own.latestPublishedVersion && (
            <Button variant="outline" size="sm" onClick={() => onAdd(seeds.own!.latestPublishedVersion!.id)} data-testid={`${testId}-add`}>
              {t("add", { name: seeds.own.name })}
            </Button>
          )}
        </p>
      )}
      {seeds.others.length > 0 && <p data-testid={`${testId}-others`}>{t("others", { names: seeds.others.map((p) => p.name).join(", "), count: seeds.others.length })}</p>}
    </div>
  );
}
