import { describe, expect, it } from "vitest";
import { hasWebGL } from "./webgl";

/** TF-106: the viewer knows when the browser has no WebGL (it then lists the elements instead). */
const docWith = (getContext: (kind: string) => unknown) => ({ createElement: () => ({ getContext }) }) as unknown as Document;

describe("hasWebGL", () => {
  it("is true with WebGL 2; WebGL 1 alone is not enough (three.js and the merged batches need WebGL 2, review D-55)", () => {
    expect(hasWebGL(docWith((k) => (k === "webgl2" ? {} : null)))).toBe(true);
    expect(hasWebGL(docWith((k) => (k === "webgl" ? {} : null)))).toBe(false);
  });
  it("is false without either, or when asking throws", () => {
    expect(hasWebGL(docWith(() => null))).toBe(false);
    expect(
      hasWebGL(
        docWith(() => {
          throw new Error("blocked");
        }),
      ),
    ).toBe(false);
  });
});
