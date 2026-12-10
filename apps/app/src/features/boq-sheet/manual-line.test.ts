import { describe, expect, it } from "vitest";
import { lineRef, templateFrom } from "./manual-line";

describe("manual lines that read other lines (review D-37)", () => {
  it("writes line(\"key\") with the engine's string escapes", () => {
    expect(lineRef("walls | Brick 300 | m2")).toBe('line("walls | Brick 300 | m2")');
    expect(lineRef('a "quoted" \\ key')).toBe('line("a \\"quoted\\" \\\\ key")');
  });

  it("offers a code's item text without blanks, else its title, and its unit when the dialog has it", () => {
    const units = ["m2", "m", "nr"];
    expect(templateFrom({ code: "B.01", title: "Walls", description: "Brick wall, 300 mm", unit: "m2" }, units)).toEqual({ description: "Brick wall, 300 mm", unit: "m2" });
    expect(templateFrom({ code: "B.02", title: "Linings", description: "Lining {thickness*1000} mm" }, units)).toEqual({ description: "Linings" });
    expect(templateFrom({ code: "B.03", title: "Odd", unit: "furlong" }, units)).toEqual({ description: "Odd" });
    expect(templateFrom(undefined, units)).toEqual({});
  });
});
