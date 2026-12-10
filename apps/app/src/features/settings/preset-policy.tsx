"use client";

import { useTranslations } from "next-intl";
import type { Schemas } from "@ifc-boq/api";
import { useLibraryPresets } from "@/api/hooks/library";
import { Field } from "@/components/field";
import { NativeSelect } from "@/components/native-select";

type Policy = Schemas["PresetPolicy"];
type Rule = Schemas["PresetKindPolicy"];
type Kind = Schemas["PresetKind"];

/** The policy's key of each preset kind (`OrgSettings.presetPolicy`), in the Setup tab's order. */
export const POLICY_KINDS: { kind: Kind; key: keyof Policy }[] = [
  { kind: "rule_set", key: "ruleSet" },
  { kind: "classification", key: "classification" },
  { kind: "dictionary", key: "dictionary" },
  { kind: "federation", key: "federation" },
  { kind: "resolution", key: "resolution" },
];

/**
 * Review D-29 (LEAD-015): which presets a BoQ or a project's defaults may newly choose, per kind: any, the firm's own
 * (company or project presets, no system preset), or only the ones ticked. The API checks it (`409 preset_not_allowed`);
 * the pickers leave out what it doesn't allow. What is already in use keeps working.
 */
export function PresetPolicyFields({ orgId, value, onChange }: { orgId: string; value: Policy | undefined; onChange: (policy: Policy) => void }) {
  const t = useTranslations("settings.general.presetPolicy");
  const kinds = useTranslations("library.kindsOne");
  const presets = useLibraryPresets(orgId, undefined, {});
  const policy = value ?? {};
  const setRule = (key: keyof Policy, rule: Rule | undefined) => {
    const next: Policy = { ...policy };
    if (!rule || rule.allow === "any") delete next[key];
    else next[key] = rule;
    onChange(next);
  };

  return (
    <section className="flex flex-col gap-4" data-testid="preset-policy">
      <div className="flex flex-col gap-1">
        <h2 className="label-caps">{t("title")}</h2>
        <p className="text-muted-foreground">{t("hint")}</p>
      </div>
      {POLICY_KINDS.map(({ kind, key }) => {
        const rule = policy[key];
        const allow = rule?.allow ?? "any";
        const listed = new Set(rule?.presetIds ?? []);
        // Examples may be listed too (a firm may allow one on purpose); archived presets are left out.
        const choices = (presets.data ?? []).filter((p) => p.kind === kind && p.layer !== "project" && !p.archived);
        return (
          <div key={key} className="flex flex-col gap-2">
            <Field id={`policy-${key}`} label={kinds(kind)}>
              <NativeSelect
                id={`policy-${key}`}
                className="w-72"
                value={allow}
                onChange={(e) => {
                  const next = e.target.value as Rule["allow"];
                  setRule(key, next === "listed" ? { allow: next, presetIds: [...listed] } : { allow: next });
                }}
                data-testid={`policy-${kind}`}
              >
                <option value="any">{t("any")}</option>
                <option value="firm">{t("firm")}</option>
                <option value="listed">{t("listed")}</option>
              </NativeSelect>
            </Field>
            {allow === "listed" && (
              <fieldset className="flex flex-col gap-1 pl-4" aria-label={t("listedLabel", { kind: kinds(kind) })}>
                {choices.length === 0 && <p className="text-muted-foreground">{t("none")}</p>}
                {choices.map((p) => (
                  <label key={p.id} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      className="size-4 accent-[var(--foreground)]"
                      checked={listed.has(p.id)}
                      onChange={(e) => {
                        const ids = new Set(listed);
                        if (e.target.checked) ids.add(p.id);
                        else ids.delete(p.id);
                        setRule(key, { allow: "listed", presetIds: [...ids] });
                      }}
                      data-testid={`policy-${kind}-preset`}
                    />
                    <span>{t("preset", { name: p.name, layer: p.layer })}</span>
                  </label>
                ))}
                {listed.size === 0 && <p className="text-error">{t("listOne")}</p>}
              </fieldset>
            )}
          </div>
        );
      })}
    </section>
  );
}
