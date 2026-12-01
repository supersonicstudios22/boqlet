import { describe, expect, it } from "vitest";
import type { Preset } from "@/api/hooks/library";
import type { CatalogueEntry } from "@/api/hooks/boqs";
import { missingSeeds } from "./seed-hint";

/** Review E-36 (N-75): the language seeds a BoQ's dictionaries leave out, the project's language first. */
const preset = (slug: string, name: string, layer = "system"): Preset =>
  ({ id: `p-${slug}`, kind: "dictionary", layer, slug, name, archived: false, latestPublishedVersion: { id: `v-${slug}`, number: 1 } }) as unknown as Preset;
const list = [preset("global-seed", "Global names"), preset("seed-nl", "Dutch names"), preset("seed-de", "German names"), preset("seed-sr", "Serbian names"), preset("firm", "Firm names", "org")];
const byVersion = new Map<string, CatalogueEntry>(list.map((p) => [p.latestPublishedVersion!.id, { preset: p, version: p.latestPublishedVersion! } as CatalogueEntry]));

describe("missingSeeds", () => {
  it("a Dutch project without seed-nl: Dutch names first, the other seeds by name; not the global seed or the firm's", () => {
    const seeds = missingSeeds(list, ["v-global-seed", "v-firm"], byVersion, "nl-NL");
    expect(seeds.own?.slug).toBe("seed-nl");
    expect(seeds.others.map((p) => p.name)).toEqual(["German names", "Serbian names"]);
  });

  it("a chosen seed is not named; an English project has no seed of its own", () => {
    const seeds = missingSeeds(list, ["v-global-seed", "v-seed-nl"], byVersion, "en-GB");
    expect(seeds.own).toBeUndefined();
    expect(seeds.others.map((p) => p.slug)).toEqual(["seed-de", "seed-sr"]);
  });

  it("an older version of a seed counts as chosen", () => {
    const older = new Map(byVersion);
    older.set("v-seed-de-old", { preset: list[2]!, version: { id: "v-seed-de-old", number: 0 } } as unknown as CatalogueEntry);
    expect(missingSeeds(list, ["v-seed-de-old"], older, "de").own).toBeUndefined();
  });
});
