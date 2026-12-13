import { describe, expect, it } from "vitest";
import { defaultBoqName } from "./default-name";

const pieces = { joined: (names: string, more: number) => (more ? `${names} +${more}` : names), named: (models: string, date: string) => `${models} – ${date}` };

describe("defaultBoqName", () => {
  it("names the models and the date", () => {
    expect(defaultBoqName(["Architecture"], "13 Dec 2026", pieces)).toBe("Architecture – 13 Dec 2026");
    expect(defaultBoqName(["Architecture", "Structure"], "13 Dec 2026", pieces)).toBe("Architecture, Structure – 13 Dec 2026");
  });
  it("counts the models past the second", () => {
    expect(defaultBoqName(["A", "B", "C", "D"], "today", pieces)).toBe("A, B +2 – today");
  });
  it("is the date alone without models", () => {
    expect(defaultBoqName([], "today", pieces)).toBe("today");
    expect(defaultBoqName(["  "], "today", pieces)).toBe("today");
  });
});
