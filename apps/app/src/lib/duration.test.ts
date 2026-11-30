import { describe, expect, it } from "vitest";
import { durationLabel } from "./duration";

const t = (key: string, { n }: { n: number }) => `${n} ${key.replace("duration", "").toLowerCase()}`;

describe("durationLabel (review D-13)", () => {
  it("uses the largest unit that divides the minutes", () => {
    expect(durationLabel(t, 15)).toBe("15 minutes");
    expect(durationLabel(t, 90)).toBe("90 minutes");
    expect(durationLabel(t, 120)).toBe("2 hours");
    expect(durationLabel(t, 720)).toBe("12 hours");
    expect(durationLabel(t, 1440)).toBe("1 days");
    expect(durationLabel(t, 10080)).toBe("7 days");
  });
});
