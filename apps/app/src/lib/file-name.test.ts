import { describe, expect, it } from "vitest";
import { safeFileName } from "./file-name";

/** QA BUG-061: "Projekat Čačak — Ђурђевдан šđžćč" became `Projekat-a-ak-_audit.csv`; a Cyrillic-only name `-_audit.csv`. */
describe("safeFileName", () => {
  it("keeps the letters of a Serbian name, Latin and Cyrillic", () => {
    expect(safeFileName("Projekat Čačak — Ђурђевдан šđžćč")).toBe("Projekat-Čačak-Ђурђевдан-šđžćč");
    expect(safeFileName("Ђурђевдан")).toBe("Ђурђевдан");
  });

  it("keeps letters and digits of other scripts, with their combining marks", () => {
    expect(safeFileName("Straße 12 – Bürohaus")).toBe("Straße-12-Bürohaus");
    expect(safeFileName("東京タワー 3")).toBe("東京タワー-3");
    expect(safeFileName("भवन")).toBe("भवन");
  });

  it("replaces what a file name can't hold, and leaves a code as it is", () => {
    expect(safeFileName('a/b\\c:d*e?"f<g>h|i')).toBe("a-b-c-d-e-f-g-h-i");
    expect(safeFileName("P-2026_014.rev")).toBe("P-2026_014.rev");
  });
});
