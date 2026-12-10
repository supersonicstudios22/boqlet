import { describe, expect, it } from "vitest";
import { STATUS_TAG } from "./status-tag";

/** Review C-54: one look per meaning; blocking is never the filled ink of confirmed. */
describe("StatusTag", () => {
  it("gives every kind its own style", () => {
    const styles = Object.values(STATUS_TAG);
    expect(new Set(styles).size).toBe(styles.length);
  });
  it("fills blocking with attention and confirmed with ink", () => {
    expect(STATUS_TAG.blocking).toContain("bg-attention");
    expect(STATUS_TAG.blocking).not.toContain("bg-foreground");
    expect(STATUS_TAG.confirmed).toContain("bg-foreground");
    expect(STATUS_TAG.working).not.toMatch(/bg-/);
  });
});
