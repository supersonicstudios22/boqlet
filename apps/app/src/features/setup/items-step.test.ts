import { describe, expect, it } from "vitest";
import type { RuleSet } from "@ifc-boq/types";
import asModelled from "../../../../../presets/rules/as-modelled.json";
import { switchedOn } from "./items-step";

/** Review C-36b: step 2 lists the BoQ items the step-1 answers switch on, not every item of the rule set. */
describe("switchedOn", () => {
  const rs = asModelled as unknown as RuleSet;
  it("leaves out items whose switch is off, keeps those with no switch", () => {
    const ids = switchedOn(rs).map((k) => k.id);
    const furniture = (rs.items ?? []).find((i) => JSON.stringify(i.enabled ?? null).includes('"include_furniture"'));
    expect(furniture, "As modelled has a furniture item behind a switch that is off").toBeTruthy();
    expect(ids).not.toContain(furniture!.id);
    const plain = (rs.items ?? []).find((i) => i.enabled === undefined);
    expect(ids).toContain(plain!.id);
  });
  it("adds an item when its switch is turned on", () => {
    const on = { ...rs, params: { ...rs.params, include_furniture: { ...rs.params.include_furniture!, value: true } } } as RuleSet;
    const furniture = (rs.items ?? []).find((i) => JSON.stringify(i.enabled ?? null).includes('"include_furniture"'))!;
    expect(switchedOn(on).map((k) => k.id)).toContain(furniture.id);
  });
});
