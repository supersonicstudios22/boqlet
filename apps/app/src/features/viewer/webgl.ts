/**
 * Whether this browser can draw the 3D view. Without it the viewer says so and lists the elements instead of failing
 * (nfr.md, TF-106). WebGL 2 is needed: three.js dropped WebGL 1 (r163), and the merged batches read each element's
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
