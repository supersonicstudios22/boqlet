/**
 * Whether this browser can draw the 3D view. Without it the viewer says so and lists the elements instead of failing
 * (overview.md, TF-106). WebGL 2 is needed: three.js dropped WebGL 1 (r163), and the merged batches read each element's
 * state with `texelFetch` and pick by integer ids (review D-55).
 */
export function hasWebGL(doc: Pick<Document, "createElement"> = document): boolean {
  try {
    const canvas = doc.createElement("canvas") as HTMLCanvasElement;
    return !!canvas.getContext("webgl2");
  } catch {
    return false;
  }
}

/** Renderer names of the software rasterisers browsers fall back to without a GPU (Chrome, Firefox, Windows, Mesa). */
const SOFTWARE = /swiftshader|llvmpipe|softpipe|lavapipe|basic render|software/i;

/**
 * Whether WebGL here is drawn without a GPU (review G-109): Chrome's SwiftShader on a machine or virtual machine without
 * one (as on CI's runners), Mesa's llvmpipe, Windows' Basic Render Driver. There the browser waits for each frame's
 * software rasterising on the page's own thread, so the viewer draws differently (`SceneView`). Asked once, before the
 * view's own context is made: a context that refuses a "major performance caveat" is refused on a software renderer,
 * and the unmasked renderer name says which one it is where the browser gives it.
 */
export function softwareWebGL(doc: Pick<Document, "createElement"> = document): boolean {
  const probe = (attributes?: WebGLContextAttributes) => {
    try {
      return (doc.createElement("canvas") as HTMLCanvasElement).getContext("webgl2", attributes) as WebGL2RenderingContext | null;
    } catch {
      return null;
    }
  };
  const release = (gl: WebGL2RenderingContext | null) => gl?.getExtension("WEBGL_lose_context")?.loseContext();
  const strict = probe({ failIfMajorPerformanceCaveat: true });
  if (!strict) {
    const any = probe();
    release(any);
    return !!any;
  }
  try {
    const info = strict.getExtension("WEBGL_debug_renderer_info");
    const name = String(strict.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : strict.RENDERER) ?? "");
    return SOFTWARE.test(name);
  } catch {
    return false;
  } finally {
    release(strict);
  }
}
