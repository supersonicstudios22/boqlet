import { describe, expect, it } from "vitest";
import { factorToPercent, percentToFactor } from "./questions-tab";

/** Review N-64: an allowance factor is typed as a percentage; the slot keeps the factor. */
describe("allowance factors as percentages", () => {
  it("reads a factor as the percentage over 1, without float noise", () => {
    expect(factorToPercent(1)).toBe(0);
    expect(factorToPercent(1.05)).toBe(5);
    expect(factorToPercent(1.1)).toBe(10);
    expect(factorToPercent(1.125)).toBe(12.5);
  });
  it("writes the percentage back as the factor", () => {
    expect(percentToFactor(5)).toBe(1.05);
    expect(percentToFactor(10)).toBe(1.1);
    expect(percentToFactor(0)).toBe(1);
    expect(percentToFactor(factorToPercent(1.0725))).toBe(1.0725);
  });
});
