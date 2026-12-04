import { describe, expect, it, vi } from "vitest";
import { hasWebGL, softwareWebGL } from "./webgl";

/** TF-106: the viewer knows when the browser has no WebGL (it then lists the elements instead). */
const docWith = (getContext: (kind: string, attributes?: WebGLContextAttributes) => unknown) => ({ createElement: () => ({ getContext }) }) as unknown as Document;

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

/** Review G-109: without a GPU the viewer draws its frames off screen (scene-view.ts); this says when. */
describe("softwareWebGL", () => {
  const UNMASKED = 0x9246;
  const RENDERER = 0x1f01;
  /** A WebGL 2 context whose renderer is `name` (unmasked when `debugInfo`), and its lose-context spy. */
  const context = (name: string, debugInfo = true) => {
    const loseContext = vi.fn();
    const gl = {
      RENDERER,
      getExtension: (ext: string) => (ext === "WEBGL_debug_renderer_info" ? (debugInfo ? { UNMASKED_RENDERER_WEBGL: UNMASKED } : null) : ext === "WEBGL_lose_context" ? { loseContext } : null),
      getParameter: (p: number) => (p === UNMASKED ? name : p === RENDERER ? (debugInfo ? "WebKit WebGL" : name) : null),
    };
    return { gl, loseContext };
  };

  it("names the software rasterisers: Chrome's SwiftShader (CI's runners), Mesa's llvmpipe, Windows' Basic Render Driver", () => {
    for (const name of [
      "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)",
      "llvmpipe (LLVM 15.0.7, 256 bits)",
      "ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11 vs_5_0 ps_5_0, D3D11)",
    ]) {
      const { gl, loseContext } = context(name);
      expect(softwareWebGL(docWith((k) => (k === "webgl2" ? gl : null))), name).toBe(true);
      expect(loseContext).toHaveBeenCalledOnce();
    }
  });

  it("is false on a GPU, by the unmasked name or, without the extension, the plain one", () => {
    expect(softwareWebGL(docWith(() => context("ANGLE (Intel, Intel(R) Iris(R) Xe Graphics (0x000046A8) Direct3D11 vs_5_0 ps_5_0, D3D11)").gl))).toBe(false);
    expect(softwareWebGL(docWith(() => context("Apple M2", false).gl))).toBe(false);
    expect(softwareWebGL(docWith(() => context("llvmpipe", false).gl))).toBe(true);
  });

  it("is true when a context is refused for a major performance caveat but given without one; false without WebGL", () => {
    const { gl, loseContext } = context("WebKit WebGL", false);
    expect(softwareWebGL(docWith((k, a) => (k === "webgl2" && !a?.failIfMajorPerformanceCaveat ? gl : null)))).toBe(true);
    expect(loseContext).toHaveBeenCalledOnce();
    expect(softwareWebGL(docWith(() => null))).toBe(false);
    expect(
      softwareWebGL(
        docWith(() => {
          throw new Error("blocked");
        }),
      ),
    ).toBe(false);
  });
});
