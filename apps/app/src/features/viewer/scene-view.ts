/**
 * Plain three.js view of the engine's geometry.glb files (one mesh node per GlobalId), so what is
 * shown is exactly what the engine measured (F07, ported from the PoC's `SceneView.ts`). React drives
 * it through a few methods; it renders on demand. Several models share one scene, each toggled as a whole (F07 §2).
 *
 * At scale (review D-55, F07 §8): the elements are merged into a few batches (`batches.ts`), each drawn with one
 * material that reads the element's colour and state (solid, ghosted, hidden) from a state texture by the element
 * index every vertex carries. A repaint is one pass over the elements and one texture upload; picking draws the
 * indices of the elements whose box is under the cursor into a 1x1 target there. Edge outlines are merged per batch
 * the same way.
 *
 * IFC is Z-up, glTF viewers are Y-up: the models are rotated once on load (into the merged world-space batches).
 */
import * as THREE from "three";
import { DEFAULT_PALETTE, type ViewerPalette } from "./palette";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { SceneIndex } from "@/api/hooks/viewer";
import { softwareWebGL } from "./webgl";
import { decodeId, emptyBoxes, inScreenBox, mergeBatch, PaintIndex, paintStates, pickSubset, planBatches, rayCandidates, STATE, STATE_WIDTH, stateRows, unionBox, visibleMask, type ElementGeometry, type MergedBatch, type PaintSets } from "./batches";

/** Mesh guid -> colour (hex), focus, picked and scope sets: see `PaintSets` (review D-55: one batched repaint). */
export type Paint = PaintSets;

export interface Box {
  min: [number, number, number];
  max: [number, number, number];
}

/** The vertex shader's state lookup: the element's texel by its index; `want` the alpha this pass draws. */
const STATE_LOOKUP = /* glsl */ `
  int boqletId = int(elementId + 0.5);
  int boqletW = textureSize(uState, 0).x;
  vec4 boqletState = texelFetch(uState, ivec2(boqletId % boqletW, boqletId / boqletW), 0);
`;
const CULL = (want: string) => /* glsl */ `if (abs(boqletState.a - ${want}) > 0.2) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);`;
const SOLID = "1.0";
const GHOST = (STATE.ghost / 255).toFixed(4);

/** A three.js material made to draw only the elements in one state, in their texel's colour (`tint`). */
function statePass<M extends THREE.Material>(material: M, uniform: { value: THREE.Texture }, want: string, tint: boolean, key: string): M {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uState = uniform;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\nattribute float elementId;\nuniform highp sampler2D uState;\n${tint ? "varying vec3 vBoqletTint;" : ""}`)
      .replace("#include <project_vertex>", `#include <project_vertex>\n{${STATE_LOOKUP}${tint ? "vBoqletTint = boqletState.rgb;" : ""}${CULL(want)}}`);
    if (tint)
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vBoqletTint;")
        .replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb = vBoqletTint;");
  };
  material.customProgramCacheKey = () => `boqlet-${key}`;
  return material;
}

/** Draws each element's index + 1 as its colour (the id buffer), only the elements in the state `uWant`. */
function pickMaterial(uniform: { value: THREE.Texture }) {
  return new THREE.ShaderMaterial({
    uniforms: { uState: uniform, uWant: { value: 1 } },
    clipping: true,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute float elementId;
      uniform highp sampler2D uState;
      uniform float uWant;
      flat varying vec3 vPick;
      #include <common>
      #include <clipping_planes_pars_vertex>
      void main() {
        #include <begin_vertex>
        #include <project_vertex>
        #include <clipping_planes_vertex>
        ${STATE_LOOKUP}
        if (abs(boqletState.a - uWant) > 0.2) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        int v = boqletId + 1;
        vPick = vec3(float((v >> 16) & 255), float((v >> 8) & 255), float(v & 255)) / 255.0;
      }`,
    fragmentShader: /* glsl */ `
      flat varying vec3 vPick;
      #include <clipping_planes_pars_fragment>
      void main() {
        #include <clipping_planes_fragment>
        gl_FragColor = vec4(vPick, 1.0);
      }`,
  });
}

interface Batch {
  geometry: THREE.BufferGeometry;
  /** The merged arrays (the geometry's own): picking copies the elements under the cursor out of them (review G-006). */
  merged: MergedBatch;
  solid: THREE.Mesh;
  ghost: THREE.Mesh;
  edges?: THREE.LineSegments;
}

/** A glTF attribute's positions as plain floats (a quantised or interleaved one is copied out). */
function positionsOf(attr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): ArrayLike<number> {
  if (!(attr as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute && attr.itemSize === 3 && !attr.normalized && attr.array instanceof Float32Array) return attr.array;
  const out = new Float32Array(attr.count * 3);
  for (let i = 0; i < attr.count; i++) out.set([attr.getX(i), attr.getY(i), attr.getZ(i)], i * 3);
  return out;
}

const nextTask = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

export class SceneView {
  /** The colours, from the design tokens (review C-55); `setPalette` after a theme change. */
  private palette: ViewerPalette = DEFAULT_PALETTE;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(45, 1, 0.05, 5000);
  private controls: OrbitControls;
  /** Rotated Z-up to Y-up: the old versions' ghosts. The merged batches are already in world space (`world`). */
  private root = new THREE.Group();
  private world = new THREE.Group();
  private pickScene = new THREE.Scene();
  private pickTarget = new THREE.WebGLRenderTarget(1, 1);
  private pixel = new Uint8Array(4);
  private raycaster = new THREE.Raycaster();
  /** Old model versions' removed elements (F08 §4 viewer): drawn, never picked or painted. */
  private ghosts = new Map<string, THREE.Group>();
  private ghostsOn = true;
  /** The performance mark for the first frame after a model loads (TS-002). */
  private frameMark: string | null = null;
  private disposed = false;

  /* The elements, by index (review D-55). */
  private guids: string[] = [];
  private idOf = new Map<string, number>();
  private classOf: string[] = [];
  private storeyOf: string[] = [];
  private models: string[] = [];
  private modelOf = new Uint16Array(0);
  /** Spaces and openings: never drawn or picked. */
  private never = new Uint8Array(0);
  private hidden = new Uint8Array(0);
  private shown = new Uint8Array(0);
  private base = new Uint32Array(0);
  private boxes: Float32Array = new Float32Array(0);
  private hiddenModels = new Set<number>();
  private isolated: Set<number> | null = null;
  private storey: string | null = null;
  private lastPaint: Paint = {};
  /** The paints' sets by element index, each converted once (a new selection converts only the selection). */
  private paintIndex = new PaintIndex(this.idOf);
  private shownCount = 0;

  private state = new Uint8Array(STATE_WIDTH * 4);
  private stateTexture: THREE.DataTexture;
  private uState: { value: THREE.Texture };
  private solidMaterial: THREE.MeshStandardMaterial;
  private ghostMaterial: THREE.MeshStandardMaterial;
  private edgeMaterial: THREE.LineBasicMaterial;
  private pickMat: THREE.ShaderMaterial;
  private batches: Batch[] = [];

  /**
   * Without a GPU (review G-109) each frame is drawn here first and shown once the browser has drawn it: drawn straight
   * into the page's canvas, the page waits for the software rasteriser at the frame's end (on CI's runners and on a
   * machine without a GPU, 0.25 s to 3 s at 200k elements). Null with a GPU: frames go straight to the canvas.
   */
  private offscreen: THREE.WebGLRenderTarget | null = null;
  private screen: { scene: THREE.Scene; camera: THREE.OrthographicCamera; quad: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> } | null = null;
  /** The frame being drawn into `offscreen`, and whether the view changed meanwhile (one more frame when it lands). */
  private inFlight = false;
  private again = false;
  /** Clicks made while a frame was being drawn, picked once it is shown. */
  private clicks: { x: number; y: number; additive: boolean; at: number }[] = [];
  private resized = false;

  private observer: ResizeObserver;
  private down: { x: number; y: number } | null = null;
  private frame = 0;
  private band: { x: number; y: number; el: HTMLDivElement } | null = null;
  onPick: (guid: string | null, additive: boolean) => void = () => undefined;
  /** Shift-drag selects every visible element whose centre is inside the box (F07 §9). */
  onBoxPick: (guids: string[]) => void = () => undefined;

  /** `software`: drawn without a GPU (`softwareWebGL`, asked once when not given). */
  constructor(private host: HTMLElement, options: { software?: boolean } = {}) {
    const software = options.software ?? softwareWebGL();
    // Review G-109: no multisampling without a GPU (4x the rasterising of every frame, done on the CPU there).
    // A transparent canvas (P64): the viewport's own colour and its 24 px grid show behind the model.
    this.renderer = new THREE.WebGLRenderer({ antialias: !software, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setClearColor(this.palette.clear, 0);
    this.renderer.localClippingEnabled = true;
    host.appendChild(this.renderer.domElement);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = false;
    this.controls.addEventListener("change", () => this.render());
    // Without a GPU (review G-109) the outlines are left out while the camera moves (each frame about half as long to
    // draw there), and drawn again once it stops.
    this.controls.addEventListener("start", () => this.moving(true));
    this.controls.addEventListener("end", () => this.moving(false));
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8f94, 2.2));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(30, 50, 20);
    this.scene.add(sun);
    this.root.rotation.x = -Math.PI / 2;
    this.scene.add(this.root);
    this.scene.add(this.world);
    this.stateTexture = this.makeStateTexture(1);
    this.uState = { value: this.stateTexture };
    this.solidMaterial = statePass(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0, side: THREE.DoubleSide }), this.uState, SOLID, true, "solid");
    this.ghostMaterial = statePass(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0, side: THREE.DoubleSide, transparent: true, opacity: 0.12, depthWrite: false }), this.uState, GHOST, true, "ghost");
    this.edgeMaterial = statePass(new THREE.LineBasicMaterial({ color: this.palette.edges, transparent: true, opacity: 0.35 }), this.uState, SOLID, false, "edges");
    this.pickMat = pickMaterial(this.uState);
    if (software) {
      // sRGB, as the canvas: the shaders write linear light, stored as sRGB, read back as linear, shown as sRGB.
      this.offscreen = new THREE.WebGLRenderTarget(1, 1, { colorSpace: THREE.SRGBColorSpace, depthBuffer: true });
      const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ map: this.offscreen.texture, transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
      quad.frustumCulled = false;
      const scene = new THREE.Scene();
      scene.add(quad);
      this.screen = { scene, camera: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), quad };
    }
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(host);
    const el = this.renderer.domElement;
    el.addEventListener("pointerdown", (e) => {
      this.down = { x: e.clientX, y: e.clientY };
      if (e.shiftKey && e.button === 0) {
        // Box selection instead of panning.
        this.controls.enabled = false;
        const band = document.createElement("div");
        // The band in the selection blue of the design tokens (review C-55, G-021), so it follows the theme.
        band.style.cssText = "position:absolute;border:1px solid var(--data-blue);background:color-mix(in srgb, var(--data-blue) 12%, transparent);pointer-events:none;";
        band.dataset.testid = "viewer-box";
        host.appendChild(band);
        this.band = { x: e.clientX, y: e.clientY, el: band };
        this.moveBand(e);
      }
    });
    el.addEventListener("pointermove", (e) => this.band && this.moveBand(e));
    el.addEventListener("pointerup", (e) => {
      const moved = this.down ? Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) : 0;
      if (this.band) {
        const { x, y, el: band } = this.band;
        band.remove();
        this.band = null;
        this.controls.enabled = true;
        if (moved >= 5) this.onBoxPick(this.inBox(x, y, e.clientX, e.clientY));
        else this.pick(e);
      } else if (this.down && moved < 5) this.pick(e);
      this.down = null;
    });
    this.resize();
  }

  private makeStateTexture(rows: number) {
    const texture = new THREE.DataTexture(this.state, STATE_WIDTH, rows, THREE.RGBAFormat, THREE.UnsignedByteType);
    texture.magFilter = THREE.NearestFilter;
    texture.minFilter = THREE.NearestFilter;
    texture.generateMipmaps = false;
    // The palette is sRGB: the GPU decodes it to linear on fetch (SRGB8_ALPHA8); the alpha (the state) stays as written.
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.needsUpdate = true;
    return texture;
  }

  /** Room for `count` elements in the per-element arrays and the state texture (it grows by whole power-of-two rows). */
  private ensureCapacity(count: number) {
    if (count <= this.modelOf.length) return;
    const cap = stateRows(count) * STATE_WIDTH;
    const grow = <T extends Uint8Array | Uint16Array | Uint32Array>(old: T, make: (n: number) => T) => {
      const next = make(cap);
      next.set(old);
      return next;
    };
    this.modelOf = grow(this.modelOf, (n) => new Uint16Array(n));
    this.never = grow(this.never, (n) => new Uint8Array(n));
    this.hidden = grow(this.hidden, (n) => new Uint8Array(n));
    this.shown = grow(this.shown, (n) => new Uint8Array(n));
    this.base = grow(this.base, (n) => new Uint32Array(n));
    this.boxes = emptyBoxes(cap, this.boxes);
    const rows = cap / STATE_WIDTH;
    if (rows !== this.stateTexture.image.height) {
      this.state = grow(this.state, (n) => new Uint8Array(n * 4));
      this.stateTexture.dispose();
      this.stateTexture = this.makeStateTexture(rows);
      this.uState.value = this.stateTexture;
    }
  }

  /** Adds one model's geometry.glb; `scene` gives each mesh's class and storey. */
  async load(model: string, glb: ArrayBuffer, scene: SceneIndex) {
    const elements = scene.elements;
    const storeyOf = (guid: string) => {
      for (let g: string | undefined = guid, n = 0; g && n < 10; g = elements[g]?.parent, n++) if (elements[g]?.storey) return elements[g]!.storey;
      return undefined;
    };
    const spaces = new Set(scene.spaces);
    const openings = new Set(scene.openings);
    // Marks for the performance suite (TS-002): parse, merge, first frame.
    performance.mark(`viewer:load:${model}`);
    const gltf = await new GLTFLoader().parseAsync(glb.slice(0), "");
    performance.mark(`viewer:parsed:${model}`);
    if (this.disposed) return;
    // The world matrices with IFC's Z-up turned to Y-up, so the batches are merged in world space.
    const holder = new THREE.Group();
    holder.rotation.x = -Math.PI / 2;
    holder.add(gltf.scene);
    holder.updateMatrixWorld(true);
    const modelIndex = this.models.push(model) - 1;
    const parts: ElementGeometry[] = [];
    const meshes: THREE.Mesh[] = [];
    gltf.scene.traverse((o) => {
      if (o instanceof THREE.Mesh) meshes.push(o);
    });
    this.ensureCapacity(this.guids.length + meshes.length);
    for (const o of meshes) {
      const guid = o.name || o.parent?.name || "";
      const position = o.geometry.getAttribute("position") as THREE.BufferAttribute | undefined;
      if (!position) continue;
      let id = this.idOf.get(guid);
      if (id === undefined) {
        id = this.guids.push(guid) - 1;
        this.idOf.set(guid, id);
        this.classOf[id] = elements[guid]?.ifcClass ?? "";
        this.storeyOf[id] = storeyOf(guid) ?? "";
        this.modelOf[id] = modelIndex;
        this.never[id] = spaces.has(guid) || openings.has(guid) ? 1 : 0;
        this.base[id] = this.baseColor(id);
      }
      // Spaces and openings are never drawn: kept out of the batches.
      if (this.never[id]) continue;
      parts.push({ id, positions: positionsOf(position), index: o.geometry.index?.array ?? null, matrix: o.matrixWorld.elements });
    }
    // Merged a batch per task, so the page answers while a large model is prepared.
    const added: { batch: Batch; parts: ElementGeometry[] }[] = [];
    for (const plan of planBatches(parts.map((p) => p.positions.length / 3))) {
      const items = plan.map((i) => parts[i]!);
      const batch = this.addBatch(items);
      added.push({ batch, parts: items });
      if (added.length > 1) await nextTask();
      if (this.disposed) return;
    }
    performance.mark(`viewer:meshes:${model}`);
    this.refresh();
    this.frameMark = `viewer:frame:${model}`;
    this.fit();
    performance.mark(`viewer:drawn:${model}`);
    this.outline(added, 0, 0, [], []);
    this.warmUp();
  }

  /**
   * The ghost pass drawn once, with nothing in it, while the page is idle after a model is in (review G-005). Its
   * program and pipeline are otherwise built on the frame that first ghosts something (a filter, or the search once
   * typing pauses), and without a GPU (software WebGL, as on CI's runners) building them held that frame and the page
   * about 90 ms on the review machine and, by the nightlies, about 200 ms on the runners (`renderer.compile` alone left
   * the pipeline to the first draw). No element is ghosted yet, so the pass culls every vertex: the picture doesn't change.
   * The pick pass the same way (review G-006): a pick at the view's centre (its box test and copy run once, compiled)
   * and one empty triangle drawn and read back, so the first click builds nothing.
   * Without a GPU (review G-109) the ghost pass alone is drawn, into a render target as every frame there is (the
   * programs are those of a render target), never while a frame is being drawn, and the pick read back only once the
   * browser has drawn it: a read-back waits for everything asked before it.
   */
  private warmUp() {
    const idle = typeof requestIdleCallback === "function" ? (run: () => void) => requestIdleCallback(run, { timeout: 2_000 }) : (run: () => void) => setTimeout(run, 200);
    idle(() => {
      if (this.disposed) return;
      if (!this.offscreen) {
        const off = this.batches.filter((b) => !b.ghost.visible);
        for (const b of off) b.ghost.visible = true;
        this.renderer.render(this.scene, this.camera);
        for (const b of off) b.ghost.visible = false;
        this.warmPick();
        return;
      }
      const ghostOnly = () => {
        if (this.disposed) return;
        if (this.inFlight) return void requestAnimationFrame(ghostOnly);
        const was = this.batches.map((b) => [b.solid.visible, b.ghost.visible, b.edges?.visible ?? false] as const);
        for (const b of this.batches) {
          b.solid.visible = false;
          b.ghost.visible = true;
          if (b.edges) b.edges.visible = false;
        }
        this.renderer.setRenderTarget(this.pickTarget);
        this.renderer.render(this.scene, this.camera);
        this.renderer.setRenderTarget(null);
        this.batches.forEach((b, i) => {
          [b.solid.visible, b.ghost.visible] = was[i]!;
          if (b.edges) b.edges.visible = was[i]![2];
        });
        this.whenDrawn(pick);
      };
      const pick = () => {
        if (this.disposed) return;
        if (this.inFlight) return void requestAnimationFrame(pick);
        this.warmPick();
      };
      ghostOnly();
    });
  }

  private warmPick() {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.pickAt(r.left + r.width / 2, r.top + r.height / 2);
    this.drawPick({ positions: new Float32Array(9), ids: new Float32Array(3), index: new Uint32Array([0, 1, 2]) }, Math.floor(r.width / 2), Math.floor(r.height / 2), Math.max(1, Math.floor(r.width)), Math.max(1, Math.floor(r.height)));
    performance.mark("viewer:warm");
  }

  private addBatch(items: ElementGeometry[]): Batch {
    const merged = mergeBatch(items, this.boxes);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(merged.positions, 3));
    geometry.setAttribute("normal", new THREE.BufferAttribute(merged.normals, 3));
    geometry.setAttribute("elementId", new THREE.BufferAttribute(merged.ids, 1));
    geometry.setIndex(new THREE.BufferAttribute(merged.index, 1));
    geometry.computeBoundingSphere();
    const solid = new THREE.Mesh(geometry, this.solidMaterial);
    const ghost = new THREE.Mesh(geometry, this.ghostMaterial);
    ghost.renderOrder = 1;
    this.world.add(solid, ghost);
    const batch = { geometry, merged, solid, ghost };
    this.batches.push(batch);
    return batch;
  }

  /**
   * Edge outlines, built after the model is shown, a slice of elements per task, merged per batch (one draw call each,
   * review D-55), so a large model is interactive at once (TS-002: building them up front was most of a 16k-element
   * model's load). Only solid elements show theirs (the state texture, as the faces).
   */
  private outline(batches: { batch: Batch; parts: ElementGeometry[] }[], b: number, from: number, positions: number[], ids: number[]) {
    if (this.disposed || b >= batches.length) return;
    const end = performance.now() + 12;
    const { batch, parts } = batches[b]!;
    const v = new THREE.Vector3();
    let i = from;
    for (; i < parts.length && performance.now() < end; i++) {
      const part = parts[i]!;
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(part.positions instanceof Float32Array ? part.positions : Float32Array.from(part.positions), 3));
      if (part.index) g.setIndex(part.index instanceof Uint32Array || part.index instanceof Uint16Array ? new THREE.BufferAttribute(part.index, 1) : Array.from(part.index));
      const edges = new THREE.EdgesGeometry(g, 35);
      const p = edges.getAttribute("position");
      const m = part.matrix ? new THREE.Matrix4().fromArray(part.matrix) : null;
      for (let k = 0; k < p.count; k++) {
        v.set(p.getX(k), p.getY(k), p.getZ(k));
        if (m) v.applyMatrix4(m);
        positions.push(v.x, v.y, v.z);
        ids.push(part.id);
      }
      g.dispose();
      edges.dispose();
    }
    if (i < parts.length) {
      setTimeout(() => this.outline(batches, b, i, positions, ids), 0);
      return;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("elementId", new THREE.Float32BufferAttribute(ids, 1));
    batch.edges = new THREE.LineSegments(geometry, this.edgeMaterial);
    this.world.add(batch.edges);
    this.render();
    setTimeout(() => this.outline(batches, b + 1, 0, [], []), 0);
  }

  /**
   * Adds the elements of an older model version that are gone from the newer one, as a red ghost
   * (F08 §4 "removed as a red ghost from the old version"). Only `keep` (their GlobalIds) is drawn.
   * Returns how many were drawn.
   */
  async loadGhost(model: string, glb: ArrayBuffer, keep: ReadonlySet<string>) {
    if (this.ghosts.has(model)) return 0;
    const gltf = await new GLTFLoader().parseAsync(glb.slice(0), "");
    const drop: THREE.Object3D[] = [];
    let drawn = 0;
    gltf.scene.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const guid = o.name || o.parent?.name || "";
      if (!keep.has(guid)) {
        drop.push(o);
        return;
      }
      drawn++;
      o.name = `ghost:${guid}`;
      o.material = new THREE.MeshStandardMaterial({ color: this.palette.change.removed, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide });
    });
    for (const o of drop) {
      o.removeFromParent();
      (o as THREE.Mesh).geometry.dispose();
    }
    const group = new THREE.Group();
    group.name = `ghost:${model}`;
    group.add(gltf.scene);
    group.visible = this.ghostsOn;
    this.ghosts.set(model, group);
    this.root.add(group);
    this.render();
    return drawn;
  }

  setGhostsVisible(on: boolean) {
    this.ghostsOn = on;
    for (const g of this.ghosts.values()) g.visible = on;
    this.render();
  }

  /** Elements drawn (spaces and openings excluded). */
  get meshCount() {
    let n = 0;
    for (let i = 0; i < this.guids.length; i++) if (!this.never[i]) n++;
    return n;
  }

  /** Elements drawn now (after model toggles, storey, hide, isolate). */
  get visibleCount() {
    return this.shownCount;
  }

  private baseColor(id: number) {
    return this.palette.classes[this.classOf[id] ?? ""] ?? this.palette.base;
  }

  /** Recomputes what is drawn and how (visibility, then the last paint), and uploads it in one go. */
  private refresh() {
    const count = this.guids.length;
    this.shownCount = visibleMask(
      { never: this.never, model: this.modelOf, hiddenModels: this.hiddenModels, storey: this.storeyOf, shownStorey: this.storey, hidden: this.hidden, isolated: this.isolated },
      count,
      this.shown,
    );
    this.repaint();
  }

  private repaint() {
    const count = this.guids.length;
    const drawn = paintStates(count, this.shown, this.base, this.paintIndex.of(this.lastPaint, count), { picked: this.palette.picked, focus: this.palette.focus, ghost: this.palette.ghost }, this.state);
    this.stateTexture.needsUpdate = true;
    // A pass with nothing in its state is skipped (no vertex work for it).
    for (const b of this.batches) {
      b.solid.visible = drawn.solid > 0;
      b.ghost.visible = drawn.ghosted > 0;
    }
    this.render();
  }

  private idsOf(guids: Iterable<string>): number[] {
    const out: number[] = [];
    for (const g of guids) {
      const id = this.idOf.get(g);
      if (id !== undefined) out.push(id);
    }
    return out;
  }

  setModelVisible(model: string, on: boolean) {
    const i = this.models.indexOf(model);
    if (i < 0) return;
    if (on) this.hiddenModels.delete(i);
    else this.hiddenModels.add(i);
    this.refresh();
  }

  /** Show one storey only (F07 §6); null shows all. */
  setStorey(storey: string | null) {
    this.storey = storey;
    this.refresh();
  }

  hide(guids: Iterable<string>) {
    for (const id of this.idsOf(guids)) this.hidden[id] = 1;
    this.refresh();
  }

  isolate(guids: Iterable<string> | null) {
    this.isolated = guids ? new Set(this.idsOf(guids)) : null;
    this.refresh();
  }

  /** Shows everything again: hidden elements, isolation, storey filter (model toggles stay). */
  reset() {
    this.hidden.fill(0);
    this.isolated = null;
    this.storey = null;
    this.setSection(null);
    this.refresh();
    this.fit();
  }

  /** One batched repaint (review D-55): every element's colour and state written once, uploaded once. */
  paint(paint: Paint) {
    this.lastPaint = paint;
    this.repaint();
  }

  /** The world-space box of these elements (all visible ones when none of them is drawn), Y-up. */
  bounds(guids?: Iterable<string>): Box | null {
    const listed = guids ? this.idsOf(guids).filter((id) => !this.never[id]) : [];
    const ids = listed.length ? listed : this.visibleIds();
    return unionBox(this.boxes, ids);
  }

  private *visibleIds() {
    for (let i = 0; i < this.guids.length; i++) if (this.shown[i]) yield i;
  }

  /** One axis-aligned section box (F07 §6); null removes it. */
  setSection(box: Box | null) {
    this.renderer.clippingPlanes = box
      ? [
          new THREE.Plane(new THREE.Vector3(1, 0, 0), -box.min[0]),
          new THREE.Plane(new THREE.Vector3(-1, 0, 0), box.max[0]),
          new THREE.Plane(new THREE.Vector3(0, 1, 0), -box.min[1]),
          new THREE.Plane(new THREE.Vector3(0, -1, 0), box.max[1]),
          new THREE.Plane(new THREE.Vector3(0, 0, 1), -box.min[2]),
          new THREE.Plane(new THREE.Vector3(0, 0, -1), box.max[2]),
        ]
      : [];
    this.render();
  }

  /** Frame these elements (all visible ones when empty). */
  fit(guids?: Iterable<string>) {
    const b = this.bounds(guids);
    if (!b) return;
    const box = new THREE.Box3(new THREE.Vector3(...b.min), new THREE.Vector3(...b.max));
    const size = box.getSize(new THREE.Vector3()).length();
    const center = box.getCenter(new THREE.Vector3());
    const dir = new THREE.Vector3(1, 0.8, 1.2).normalize();
    this.camera.position.copy(center).addScaledVector(dir, Math.max(size, 2) * 1.3);
    this.camera.near = Math.max(size / 1000, 0.01);
    this.camera.far = size * 20 + 100;
    this.camera.updateProjectionMatrix();
    this.controls.target.copy(center);
    this.controls.update();
    this.render();
  }

  /**
   * GPU picking (review D-55): the elements whose box the ray under the cursor crosses (review G-006: a box test per
   * element, then only those elements, not every batch) are drawn with each element's index as its colour into a 1x1
   * target under the cursor, solid elements first; ghosted ones are still clickable when nothing solid is there.
   */
  private pickAt(clientX: number, clientY: number): string | null {
    const r = this.renderer.domElement.getBoundingClientRect();
    if (!r.width || !r.height || !this.batches.length) return null;
    const dpr = this.renderer.getPixelRatio();
    const width = Math.max(1, Math.floor(r.width * dpr));
    const height = Math.max(1, Math.floor(r.height * dpr));
    const x = Math.floor((clientX - r.left) * dpr);
    const y = Math.floor((clientY - r.top) * dpr);
    if (x < 0 || y < 0 || x >= width || y >= height) return null;
    // The ray through the pixel's centre: the one sample the 1x1 pass takes.
    this.raycaster.setFromCamera(new THREE.Vector2(((x + 0.5) / width) * 2 - 1, 1 - ((y + 0.5) / height) * 2), this.camera);
    const { origin, direction } = this.raycaster.ray;
    const count = this.guids.length;
    const candidates = rayCandidates(this.boxes, this.shown, count, [origin.x, origin.y, origin.z], [direction.x, direction.y, direction.z]);
    if (!candidates.length) return null;
    const wanted = new Uint8Array(count);
    for (const id of candidates) wanted[id] = 1;
    const subset = pickSubset(this.batches.map((b) => b.merged), wanted);
    if (!subset) return null;
    const found = this.drawPick(subset, x, y, width, height);
    return found === null || found >= count ? null : this.guids[found]!;
  }

  /** Draws `geometry` as element ids into the 1x1 target at pixel (x, y) of a `width` x `height` view: the id there, or null. */
  private drawPick(geometry: { positions: Float32Array; ids: Float32Array; index: Uint32Array }, x: number, y: number, width: number, height: number): number | null {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(geometry.positions, 3));
    g.setAttribute("elementId", new THREE.BufferAttribute(geometry.ids, 1));
    g.setIndex(new THREE.BufferAttribute(geometry.index, 1));
    const mesh = new THREE.Mesh(g, this.pickMat);
    mesh.frustumCulled = false;
    this.pickScene.add(mesh);
    const clear = this.renderer.getClearColor(new THREE.Color());
    const alpha = this.renderer.getClearAlpha();
    this.camera.setViewOffset(width, height, x, y, 1, 1);
    this.renderer.setRenderTarget(this.pickTarget);
    this.renderer.setClearColor(0x000000, 0);
    try {
      for (const want of [1, STATE.ghost / 255]) {
        this.pickMat.uniforms.uWant!.value = want;
        this.renderer.clear();
        this.renderer.render(this.pickScene, this.camera);
        this.renderer.readRenderTargetPixels(this.pickTarget, 0, 0, 1, 1, this.pixel);
        const id = decodeId(this.pixel[0]!, this.pixel[1]!, this.pixel[2]!);
        if (id !== null) return id;
      }
      return null;
    } finally {
      this.renderer.setRenderTarget(null);
      this.renderer.setClearColor(clear, alpha);
      this.camera.clearViewOffset();
      this.pickScene.remove(mesh);
      g.dispose();
    }
  }

  private pick(e: PointerEvent) {
    const click = { x: e.clientX, y: e.clientY, additive: e.shiftKey || e.ctrlKey || e.metaKey, at: performance.now() };
    // Without a GPU (review G-109) a click while a frame is being drawn is picked once that frame is shown: the pick's
    // read-back would otherwise hold the page until the software rasteriser has finished the frame.
    if (this.inFlight) this.clicks.push(click);
    else this.pickClick(click);
  }

  private pickClick(click: { x: number; y: number; additive: boolean; at: number }) {
    const started = performance.now();
    const guid = this.pickAt(click.x, click.y);
    // Timed for the performance suite, with whether it found an element (review G-006) and how long it waited for a
    // frame being drawn (review G-109; always 0 with a GPU).
    performance.measure("viewer:pick", { start: started, end: performance.now(), detail: { hit: guid !== null, waited: started - click.at } });
    this.onPick(guid, click.additive);
  }

  private moveBand(e: PointerEvent) {
    if (!this.band) return;
    const r = this.host.getBoundingClientRect();
    const [x0, x1] = [Math.min(this.band.x, e.clientX), Math.max(this.band.x, e.clientX)];
    const [y0, y1] = [Math.min(this.band.y, e.clientY), Math.max(this.band.y, e.clientY)];
    Object.assign(this.band.el.style, { left: `${x0 - r.left}px`, top: `${y0 - r.top}px`, width: `${x1 - x0}px`, height: `${y1 - y0}px` });
  }

  /** Visible elements whose bounding-box centre projects inside the screen rectangle. */
  private inBox(ax: number, ay: number, bx: number, by: number): string[] {
    const r = this.renderer.domElement.getBoundingClientRect();
    const c = new THREE.Vector3();
    const pickable = this.never.map((n) => (n ? 0 : 1));
    const ids = inScreenBox(this.boxes, this.shown, pickable, this.guids.length, (x, y, z) => {
      c.set(x, y, z).project(this.camera);
      if (c.z > 1) return null;
      return [r.left + ((c.x + 1) / 2) * r.width, r.top + ((1 - c.y) / 2) * r.height];
    }, { x0: Math.min(ax, bx), x1: Math.max(ax, bx), y0: Math.min(ay, by), y1: Math.max(ay, by) });
    return ids.map((id) => this.guids[id]!);
  }

  private resize() {
    const w = this.host.clientWidth;
    const h = this.host.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    if (this.offscreen) {
      const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
      this.offscreen.setSize(size.x, size.y);
      // A frame being drawn was drawn at the old size, into the old target: not shown, drawn again.
      this.resized = this.inFlight;
    }
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.render();
  }

  private moving(on: boolean) {
    if (!this.offscreen) return;
    this.edgeMaterial.visible = !on;
    if (!on) this.render();
  }

  private render() {
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => this.draw());
  }

  private draw() {
    if (this.disposed) return;
    if (!this.offscreen) {
      this.renderer.render(this.scene, this.camera);
      this.drawn();
      return;
    }
    // Without a GPU (review G-109): one frame at a time, drawn off screen; the page carries on while it is rasterised.
    if (this.inFlight) {
      this.again = true;
      return;
    }
    this.renderer.setRenderTarget(this.offscreen);
    this.renderer.render(this.scene, this.camera);
    this.renderer.setRenderTarget(null);
    this.inFlight = true;
    this.whenDrawn(() => {
      this.inFlight = false;
      if (this.resized) {
        this.resized = false;
        this.again = true;
      } else {
        // Copied to the canvas: a quad textured with the frame, outside any section box.
        const planes = this.renderer.clippingPlanes;
        this.renderer.clippingPlanes = [];
        this.renderer.render(this.screen!.scene, this.screen!.camera);
        this.renderer.clippingPlanes = planes;
        this.drawn();
      }
      for (const click of this.clicks.splice(0)) this.pickClick(click);
      // The next frame on the next animation frame, after the browser has shown this one.
      if (this.again) {
        this.again = false;
        this.render();
      }
    });
  }

  /** Runs `then` (in an animation frame) once the browser has drawn everything asked of WebGL so far: asked once a frame, never waited for. */
  private whenDrawn(then: () => void) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () =>
      requestAnimationFrame(() => {
        if (this.disposed) return;
        if (!sync) return void then();
        if (gl.getSyncParameter(sync, gl.SYNC_STATUS) !== gl.SIGNALED && !gl.isContextLost()) return void poll();
        gl.deleteSync(sync);
        then();
      });
    poll();
  }

  /** A frame is on the canvas: `viewer:shown` (the latest only) times it for the performance suite (review G-109). */
  private drawn() {
    if (this.frameMark) performance.mark(this.frameMark);
    this.frameMark = null;
    performance.clearMarks("viewer:shown");
    performance.mark("viewer:shown");
  }

  /** New colours (a theme change, review C-55): the background and edges now, the elements' class colours too. */
  setPalette(palette: ViewerPalette) {
    this.palette = palette;
    this.renderer.setClearColor(palette.clear, 0);
    this.edgeMaterial.color.set(palette.edges);
    for (let i = 0; i < this.guids.length; i++) this.base[i] = this.baseColor(i);
    this.repaint();
  }

  dispose() {
    this.disposed = true;
    this.observer.disconnect();
    cancelAnimationFrame(this.frame);
    this.offscreen?.dispose();
    this.screen?.quad.geometry.dispose();
    this.screen?.quad.material.dispose();
    this.controls.dispose();
    for (const b of this.batches) {
      b.geometry.dispose();
      b.edges?.geometry.dispose();
    }
    this.root.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments) {
        o.geometry.dispose();
        (o.material as THREE.Material).dispose();
      }
    });
    for (const m of [this.solidMaterial, this.ghostMaterial, this.edgeMaterial, this.pickMat]) m.dispose();
    this.stateTexture.dispose();
    this.pickTarget.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
