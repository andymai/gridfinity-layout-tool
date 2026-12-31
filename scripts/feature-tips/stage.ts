/**
 * The 3D stage for feature-tip clips: the dev-only `?devThumbnails=1` route
 * (the designer's own generation + PreviewCanvas, chrome hidden), rendered
 * frame by frame from a fixed camera, with the backdrop quad and ghost
 * overlays hidden and the part composited onto each theme's card surface in
 * the page. Each frame comes back as one PNG per theme.
 */

import { chromium } from '@playwright/test';
import type { Browser, Page } from '@playwright/test';
import type {
  Camera as ThreeCamera,
  HemisphereLight,
  LineSegments,
  Material,
  Mesh,
  Object3D,
  PerspectiveCamera,
  Scene,
  ShaderMaterial,
  Vector3,
  WebGLRenderer,
} from 'three';
import type { BinParams } from '../../src/features/bin-designer/types';
import type {
  ApartOffsetsModule,
  BaseplateDefaultsModule,
  BaseplatePageStoreModule,
  BaseplatePanelStateModule,
  CanvasViewsModule,
  DefaultsModule,
  DesignerStoreModule,
  HingeLidPlanModule,
  ThemeColorsModule,
} from './appModules';

export type Theme = 'light' | 'dark';
export type ThemeFrames = Record<Theme, Buffer>;

/**
 * The corners of each visible part's own box. Framing on these, rather than
 * one box around everything, leaves no room for the empty corners of a union:
 * a hinged lid standing open would otherwise shrink the bin to a third.
 */
export interface Bounds {
  points: [number, number, number][];
}

export interface Camera {
  /** Degrees around Z, 0 = +X. */
  az: number;
  /** Degrees above the XY plane. */
  el: number;
  /** Fraction of the frame's width and height the part's box may reach. */
  fill: number;
  fov: number;
}

/**
 * The designer's isometric direction, raised: at the preset's height the walls
 * hide the floor, scoops and pockets a tip is about. Much higher and a bin
 * flattens into a tray.
 */
export const CLIP_CAMERA: Camera = { az: -45, el: 55, fill: 0.86, fov: 45 };

export interface View {
  camera: Camera;
  center: [number, number, number];
  dist: number;
}

export function lerpView(a: View, b: View, t: number): View {
  return {
    camera: a.camera,
    center: [0, 1, 2].map(
      (i) => (a.center[i] ?? 0) + ((b.center[i] ?? 0) - (a.center[i] ?? 0)) * t
    ) as [number, number, number],
    dist: a.dist + (b.dist - a.dist) * t,
  };
}

export type ParamOverrides = { [K in keyof BinParams]?: unknown };

export interface Stage {
  page: Page;
  setParams(overrides: ParamOverrides): Promise<void>;
  /**
   * Opens the lid (mm for a capping or sliding lid, degrees for a hinged one),
   * or on a lidless bin drops the detachable feet (mm).
   */
  setLidOffset(value: number): Promise<void>;
  lidOffsetMax(): Promise<number>;
  bounds(): Promise<Bounds>;
  /** Frames `bounds` from the camera's angles so every point fits and the whole is centred. */
  fit(camera: Camera, bounds: Bounds): Promise<View>;
  /** Paints the part in `color` (a palette hex) from the next render on; null restores the preview colour. */
  setTint(color: string | null): void;
  /**
   * From the next render and bounds on, shows the label plates in their
   * sockets, raised `mm` above the seat; null hides them with the overlays.
   */
  setPlateLift(mm: number | null): void;
  render(view: View): Promise<ThemeFrames>;
  blend(a: ThemeFrames, b: ThemeFrames, t: number): Promise<ThemeFrames>;
  close(): Promise<void>;
}

const GPU_ARGS = [
  '--use-angle=vulkan',
  '--enable-features=Vulkan',
  '--ignore-gpu-blocklist',
  '--enable-gpu',
];

const toBuffer = (dataUrl: string): Buffer => Buffer.from(dataUrl.split(',')[1] ?? '', 'base64');
const toFrames = (urls: Record<Theme, string>): ThemeFrames => ({
  light: toBuffer(urls.light),
  dark: toBuffer(urls.dark),
});
const toDataUrls = (frames: ThemeFrames): Record<Theme, string> => ({
  light: `data:image/png;base64,${frames.light.toString('base64')}`,
  dark: `data:image/png;base64,${frames.dark.toString('base64')}`,
});

export async function openStage(
  base: string,
  size: { width: number; height: number },
  surfaces: Record<Theme, string>
): Promise<Stage> {
  const browser: Browser = await chromium.launch({ args: GPU_ARGS });
  try {
    return await setUpStage(browser, base, size, surfaces);
  } catch (e) {
    await browser.close();
    throw e;
  }
}

/** Stored baseplate settings a clip sets over the defaults, on a custom grid size. */
export type BaseplateOverrides = Record<string, unknown>;

export interface BaseplateStage extends StageView {
  page: Page;
  /** Builds the plate and waits for it; `exploded` pulls split pieces apart. */
  setParams(overrides: BaseplateOverrides, view?: 'assembled' | 'exploded'): Promise<void>;
  /** Moves the preview's Separate slider by keyboard, in whole millimetres. */
  setStackSeparation(mm: number): Promise<void>;
}

/** The same frames, from the baseplate page's own preview. */
export async function openBaseplateStage(
  base: string,
  size: { width: number; height: number },
  surfaces: Record<Theme, string>
): Promise<BaseplateStage> {
  const browser: Browser = await chromium.launch({ args: GPU_ARGS });
  try {
    const page = await newStagePage(browser, size);
    await page.goto(`${base}/baseplate`);
    await sizePreview(page, size);
    const stage: BaseplateStage = {
      page,
      async setParams(overrides, view = 'assembled') {
        await page.evaluate(
          async ([o, v]) => {
            const { replaceBaseplateParams } = (await import(
              '/src/features/baseplate/components/BaseplatePanel/panelState.ts' satisfies string
            )) as BaseplatePanelStateModule;
            const { DEFAULT_BASEPLATE_PARAMS } = (await import(
              '/src/core/baseplateDefaults.ts' satisfies string
            )) as BaseplateDefaultsModule;
            const { useBaseplatePageStore } = (await import(
              '/src/features/baseplate/store/baseplatePageStore.ts' satisfies string
            )) as BaseplatePageStoreModule;
            const store = useBaseplatePageStore;
            const snapshot = (): unknown[] => {
              const st = store.getState();
              return [st.generation.mesh, st.pieceMeshes, st.generation.status];
            };
            const before = snapshot();
            replaceBaseplateParams({ ...DEFAULT_BASEPLATE_PARAMS, syncWithLayout: false, ...o });
            store.getState().setSplitViewMode(v);
            // A draft lands first and an exact build, or a deferred plate's
            // Manifold draft, replaces it; the plate is done once it stops changing.
            const started = performance.now();
            let last = before;
            let stableSince = started;
            for (;;) {
              const now = snapshot();
              if (now[2] === 'error') throw new Error('generation failed');
              if (now.some((v, i) => v !== last[i])) {
                last = now;
                stableSince = performance.now();
              }
              const moved = last.some((v, i) => v !== before[i]);
              const quiet = performance.now() - stableSince > 1500;
              if (quiet && now[2] !== 'generating' && (moved || performance.now() - started > 4000))
                break;
              if (performance.now() - started > 180000) throw new Error('generation timed out');
              await new Promise((r) => setTimeout(r, 40));
            }
            for (let n = 0; n < 8; n++) await new Promise((r) => requestAnimationFrame(r));
          },
          [overrides, view] as const
        );
      },
      async setStackSeparation(mm) {
        const slider = page.getByRole('slider', {
          name: 'Separate the print stack to inspect it',
        });
        if ((await slider.count()) === 0) {
          await page.getByRole('button', { name: 'Take apart', exact: true }).click();
        }
        const target = Math.round(mm);
        const now = Number(await slider.getAttribute('aria-valuenow'));
        const key = target > now ? 'ArrowUp' : 'ArrowDown';
        for (let i = 0; i < Math.abs(target - now); i++) await slider.press(key);
      },
      ...viewOf(page, browser),
    };
    await page.waitForFunction(
      () =>
        (window as unknown as { __observed: unknown[] }).__observed.some(
          (o) => (o as { isWebGLRenderer?: boolean } | null)?.isWebGLRenderer === true
        ),
      null,
      { timeout: 120000 }
    );
    // The preview renders on demand: the bridge reads the camera off a render,
    // so it installs while a first plate builds.
    const first = stage.setParams({ baseplateWidth: 1, baseplateDepth: 1 });
    await Promise.all([
      first,
      page.evaluate(installBridge, { surfaces, kind: 'baseplate' as const }),
    ]);
    return stage;
  } catch (e) {
    await browser.close();
    throw e;
  }
}

/**
 * The panel and the header share the window with the preview, and the encoder
 * scales every frame to 4:3, so the window grows until the canvas alone has
 * the frame size. Any other canvas shape stretches the plate.
 */
async function sizePreview(page: Page, size: { width: number; height: number }): Promise<void> {
  const canvas = page.locator('canvas').first();
  await canvas.waitFor({ state: 'visible', timeout: 120000 });
  for (let pass = 0; pass < 5; pass++) {
    const box = await canvas.boundingBox();
    if (!box) throw new Error('no preview canvas');
    const was = [Math.round(box.width), Math.round(box.height)] as const;
    const [dw, dh] = [size.width - was[0], size.height - was[1]];
    if (dw === 0 && dh === 0) return;
    const viewport = page.viewportSize() ?? size;
    await page.setViewportSize({ width: viewport.width + dw, height: viewport.height + dh });
    await page.waitForFunction(
      ([w, h]) => {
        const c = document.querySelector('canvas');
        return c !== null && (c.clientWidth !== w || c.clientHeight !== h);
      },
      was,
      { timeout: 10000 }
    );
  }
  throw new Error('the preview canvas never reached the frame size');
}

async function setUpStage(
  browser: Browser,
  base: string,
  size: { width: number; height: number },
  surfaces: Record<Theme, string>
): Promise<Stage> {
  const page = await newStagePage(browser, size);
  const view = viewOf(page, browser);

  const tiny = Buffer.from(JSON.stringify({ width: 1, depth: 1, height: 3 })).toString('base64');
  await page.goto(`${base}/?devThumbnails=1&params=${tiny}`);
  await page.waitForFunction(
    () => (window as unknown as { __thumbnailReady?: boolean }).__thumbnailReady === true,
    null,
    { timeout: 120000 }
  );
  await page.evaluate(installBridge, { surfaces, kind: 'bin' as const });

  return {
    page,
    async setParams(overrides) {
      await page.evaluate(async (o) => {
        const { useDesignerStore } = (await import(
          '/src/features/bin-designer/store/designer.ts' satisfies string
        )) as DesignerStoreModule;
        const { DEFAULT_BIN_PARAMS } = (await import(
          '/src/features/bin-designer/constants/defaults.ts' satisfies string
        )) as DefaultsModule;
        const before = useDesignerStore.getState().generation.mesh;
        // Overrides name only what a clip changes (one wall's cutout, say), so
        // nested objects merge into the defaults all the way down.
        const isRecord = (x: unknown): x is Record<string, unknown> =>
          typeof x === 'object' && x !== null && !Array.isArray(x);
        const deepMerge = (d: unknown, v: unknown): unknown => {
          if (!isRecord(d) || !isRecord(v)) return v;
          const out: Record<string, unknown> = { ...d };
          for (const [k, x] of Object.entries(v)) out[k] = deepMerge(d[k], x);
          return out;
        };
        // A fresh copy: the store freezes what it holds, and some setters write
        // into the params they are given.
        const merged = structuredClone(deepMerge(DEFAULT_BIN_PARAMS, o)) as Record<string, unknown>;
        // setParams merges, so optional fields a previous design set must be cleared.
        for (const k of [
          'cellMask',
          'surfaceText',
          'pullTab',
          'slant',
          'lowFront',
          'floorTexture',
          'wallTexture',
          'wallLabelSlots',
          'interiorFilletMm',
        ])
          if (!(k in o)) merged[k] = undefined;
        useDesignerStore.getState().setParams(merged);
        // A Manifold draft lands first and can show holes the exact build fills,
        // so wait for a new, exact mesh. A cache hit never replaces the mesh,
        // hence the grace period before an unchanged one counts as built.
        const started = performance.now();
        for (;;) {
          const g = useDesignerStore.getState().generation;
          if (g.status === 'error') throw new Error('generation failed');
          const exact = g.status === 'complete' && !g.isDraft;
          if (exact && (g.mesh !== before || performance.now() - started > 2500)) break;
          if (performance.now() - started > 120000) throw new Error('generation timed out');
          await new Promise((r) => setTimeout(r, 40));
        }
      }, overrides);
      await page.evaluate(() => (window as unknown as Bridge).__tip.settle(6));
    },
    async setLidOffset(value) {
      await page.evaluate((v) => (window as unknown as Bridge).__tip.setLidOffset(v), value);
      await page.evaluate(() => (window as unknown as Bridge).__tip.settle(3));
    },
    lidOffsetMax: () => page.evaluate(() => (window as unknown as Bridge).__tip.lidOffsetMax()),
    ...view,
  };
}

async function newStagePage(
  browser: Browser,
  size: { width: number; height: number }
): Promise<Page> {
  const ctx = await browser.newContext({
    viewport: size,
    deviceScaleFactor: 2,
    // The PWA worker answers fetches before the dev server sees them.
    serviceWorkers: 'block',
  });
  await ctx.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    // tsx compiles with keepNames, which wraps named functions in a module-level
    // `__name` helper that does not exist inside page.evaluate.
    w.__name = (f: unknown) => f;
    const observed: unknown[] = [];
    w.__observed = observed;
    w.__THREE_DEVTOOLS__ = {
      dispatchEvent: (e: { detail: unknown }) => observed.push(e.detail),
    };
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.error('pageerror', e.message));
  return page;
}

type StageView = Pick<
  Stage,
  'bounds' | 'fit' | 'setTint' | 'setPlateLift' | 'render' | 'blend' | 'close'
>;

function viewOf(page: Page, browser: Browser): StageView {
  let tint: string | null = null;
  let plateLift: number | null = null;
  return {
    bounds: () =>
      page.evaluate((lift) => (window as unknown as Bridge).__tip.bounds(lift), plateLift),
    fit: (camera, bounds) =>
      page.evaluate(([c, b]) => (window as unknown as Bridge).__tip.fit(c, b), [
        camera,
        bounds,
      ] as const),
    setTint(color) {
      tint = color;
    },
    setPlateLift(mm) {
      plateLift = mm;
    },
    async render(view) {
      const urls = await page.evaluate(
        ([v, c, lift]) => (window as unknown as Bridge).__tip.render(v, c, lift),
        [view, tint, plateLift] as const
      );
      return toFrames(urls);
    },
    async blend(a, b, t) {
      const urls = await page.evaluate(
        ([x, y, k]) => (window as unknown as Bridge).__tip.blend(x, y, k),
        [toDataUrls(a), toDataUrls(b), t] as const
      );
      return toFrames(urls);
    },
    close: () => browser.close(),
  };
}

type Tintable = Material & {
  color?: { getHex(): number; set(c: string): void; setHex(h: number): void };
  emissive?: { getHex(): number; set(c: string): void; setHex(h: number): void };
};

interface Bridge {
  __tip: {
    settle(frames: number): Promise<void>;
    setLidOffset(value: number): Promise<void>;
    lidOffsetMax(): Promise<number>;
    bounds(plateLift: number | null): Bounds;
    fit(camera: Camera, bounds: Bounds): View;
    render(view: View, tint: string | null, plateLift: number | null): Record<Theme, string>;
    blend(
      a: Record<Theme, string>,
      b: Record<Theme, string>,
      t: number
    ): Promise<Record<Theme, string>>;
  };
}

async function installBridge({
  surfaces,
  kind,
}: {
  surfaces: Record<Theme, string>;
  kind: 'bin' | 'baseplate';
}): Promise<void> {
  const EDGE_OPACITY = 0.4;
  const w = window as unknown as { __observed: unknown[]; __tip?: Bridge['__tip'] };
  const flag = (o: unknown, key: string): boolean =>
    typeof o === 'object' && o !== null && (o as Record<string, unknown>)[key] === true;
  const isMesh = (o: Object3D): o is Mesh => flag(o, 'isMesh');
  const isLines = (o: Object3D): o is LineSegments => flag(o, 'isLineSegments');
  const isScene = (o: Object3D): o is Scene => flag(o, 'isScene');
  const isHemisphere = (o: Object3D): o is HemisphereLight => flag(o, 'isHemisphereLight');
  const isPerspective = (c: ThreeCamera): c is PerspectiveCamera => flag(c, 'isPerspectiveCamera');
  const materialsOf = (o: Mesh | LineSegments): Material[] =>
    Array.isArray(o.material) ? o.material : [o.material];

  const renderer = w.__observed.filter((o): o is WebGLRenderer => flag(o, 'isWebGLRenderer')).pop();
  if (!renderer) throw new Error('no renderer reported by the devtools hook');
  // Read the camera off a render call: the canvas only exposes the renderer.
  // The view cube has a scene of its own, drawn through an orthographic camera.
  const seen: { model: { scene: Scene; camera: PerspectiveCamera } | null } = { model: null };
  const original = renderer.render.bind(renderer);
  renderer.render = (s: Object3D, c: ThreeCamera) => {
    if (isScene(s) && isPerspective(c)) seen.model = { scene: s, camera: c };
    original(s, c);
  };
  // The canvas renders on demand, so nudge it until one render reveals the camera.
  for (let i = 0; i < 60 && !seen.model; i++) {
    window.dispatchEvent(new Event('resize'));
    await new Promise((r) => requestAnimationFrame(r));
  }
  renderer.render = original;
  if (!seen.model) throw new Error('the preview never rendered in perspective');
  const { scene: model, camera } = seen.model;
  const vec = (x = 0, y = 0, z = 0): Vector3 => camera.position.clone().set(x, y, z);

  const scene = (): Scene => model;

  // Everything that isn't the part: the gradient backdrop and the ghost overlays.
  // A baseplate scene adds a floor grid shader and flat hover planes.
  const chrome = (o: Object3D): boolean => {
    if (o.renderOrder >= 2) return true;
    // The plate's own edges draw at order 1; its dimension lines at 0.
    if (kind === 'baseplate' && isLines(o)) return o.renderOrder !== 1;
    if (!isMesh(o) || Array.isArray(o.material)) return false;
    const material = o.material as Partial<ShaderMaterial> & { isMeshBasicMaterial?: boolean };
    if (kind === 'baseplate') {
      return material.uniforms !== undefined || material.isMeshBasicMaterial === true;
    }
    return Boolean(material.uniforms?.colorTop);
  };
  // The label plates share the overlays' render order, and each is drawn twice:
  // seated at the pose the worker reports, and again in a reference row beside
  // the bin. Only the seated draw sits on its seat.
  const { useDesignerStore } = (await import(
    '/src/features/bin-designer/store/designer.ts' satisfies string
  )) as DesignerStoreModule;
  const seatedPlates = (s: Scene): Set<Object3D> => {
    const seats = useDesignerStore.getState().generation.mesh?.labelPlates?.plates ?? [];
    const found = new Set<Object3D>();
    s.traverse((o) => {
      if (!isMesh(o) || o.renderOrder !== 2) return;
      const { x, y, z } = o.position;
      const seated = seats.some(
        (p) => Math.abs(x - p.seatX) + Math.abs(y - p.seatY) + Math.abs(z - p.seatZ) < 1e-3
      );
      if (seated) found.add(o);
    });
    return found;
  };
  const withHidden = <T>(s: Scene, plateLift: number | null, fn: () => T): T => {
    const plates = plateLift === null ? new Set<Object3D>() : seatedPlates(s);
    const lift = plateLift ?? 0;
    const hidden: Object3D[] = [];
    s.traverse((o) => {
      if (o.visible && chrome(o) && !plates.has(o)) {
        hidden.push(o);
        o.visible = false;
      }
    });
    for (const plate of plates) plate.position.z += lift;
    try {
      return fn();
    } finally {
      for (const plate of plates) plate.position.z -= lift;
      for (const o of hidden) o.visible = true;
    }
  };

  const onSurface = (src: HTMLCanvasElement, color: string): string => {
    const c = document.createElement('canvas');
    c.width = src.width;
    c.height = src.height;
    const g = c.getContext('2d');
    if (!g) throw new Error('no 2d context');
    g.fillStyle = color;
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(src, 0, 0);
    return c.toDataURL('image/png');
  };

  // The hemisphere light's ground colour is the one theme-dependent input to
  // the part's shading, so each theme's frame is lit the way that theme's
  // preview lights it.
  const { THREE_COLORS } = (await import(
    '/src/shared/hooks/useThreeColors.ts' satisfies string
  )) as ThemeColorsModule;
  const hemisphere = (): HemisphereLight => {
    const found: HemisphereLight[] = [];
    scene().traverse((o) => {
      if (isHemisphere(o)) found.push(o);
    });
    const light = found.at(0);
    if (!light) throw new Error('no hemisphere light in the preview scene');
    return light;
  };

  const axes = (cam: Camera) => {
    const a = (cam.az * Math.PI) / 180;
    const e = (cam.el * Math.PI) / 180;
    const toCamera = vec(Math.cos(a) * Math.cos(e), Math.sin(a) * Math.cos(e), Math.sin(e));
    const right = toCamera
      .clone()
      .negate()
      .cross(vec(0, 0, 1))
      .normalize();
    const up = right.clone().cross(toCamera.clone().negate());
    return { toCamera, right, up };
  };

  const load = (url: string): Promise<HTMLImageElement> =>
    new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = url;
    });

  w.__tip = {
    settle: (frames: number) =>
      new Promise<void>((resolve) => {
        let n = 0;
        const tick = (): void => {
          if (++n >= frames) resolve();
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
    async setLidOffset(value: number): Promise<void> {
      const views = (await import(
        '/src/features/bin-designer/components/PreviewCanvas/canvasViews.ts' satisfies string
      )) as CanvasViewsModule;
      const view = views.visibleCanvasView();
      if (!view) throw new Error('the preview is not open');
      view.write({ ...view.read(), pose: null, lidOffsetMm: value, feetOffsetMm: value });
    },
    async lidOffsetMax(): Promise<number> {
      const [hinge, { PART_OFFSET_MAX }, { useDesignerStore }] = (await Promise.all([
        import('/src/shared/utils/hingeLidPlan.ts' satisfies string),
        import(
          '/src/features/bin-designer/components/PreviewCanvas/apartOffsets.ts' satisfies string
        ),
        import('/src/features/bin-designer/store/designer.ts' satisfies string),
      ])) as [HingeLidPlanModule, ApartOffsetsModule, DesignerStoreModule];
      const { params } = useDesignerStore.getState();
      return hinge.planHingeLid(params).geometry?.stopAngleDeg ?? PART_OFFSET_MAX;
    },
    bounds(plateLift: number | null): Bounds {
      const s = scene();
      return withHidden(s, plateLift, () => {
        const points: [number, number, number][] = [];
        s.updateMatrixWorld(true);
        s.traverse((o) => {
          if (!o.visible || !(isMesh(o) || isLines(o))) return;
          for (let p: Object3D | null = o; p; p = p.parent) if (!p.visible) return;
          o.geometry.computeBoundingBox();
          const b = o.geometry.boundingBox;
          if (!b || !Number.isFinite(b.min.x)) return;
          const { min, max } = b.clone().applyMatrix4(o.matrixWorld);
          for (const x of [min.x, max.x])
            for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) points.push([x, y, z]);
        });
        if (points.length === 0) throw new Error('nothing visible to frame');
        return { points };
      });
    },
    fit(cam: Camera, bounds: Bounds): View {
      const points = bounds.points.map((p) => vec(...p));
      const center = points.reduce((sum, p) => sum.add(p), vec()).multiplyScalar(1 / points.length);
      const canvas = renderer.domElement;
      const vf = (cam.fov * Math.PI) / 180;
      const hf = 2 * Math.atan(Math.tan(vf / 2) * (canvas.width / canvas.height));
      const { toCamera, right, up } = axes(cam);
      // Pull back until every point projects inside the frame, then slide the
      // view so the projection is centred; repeat, since the slide moves depths.
      const tanH = Math.tan(hf / 2) * cam.fill;
      const tanV = Math.tan(vf / 2) * cam.fill;
      let dist = 0;
      for (let pass = 0; pass < 4; pass++) {
        dist = 0;
        for (const point of points) {
          const p = point.clone().sub(center);
          const depth = p.dot(toCamera);
          dist = Math.max(
            dist,
            Math.abs(p.dot(right)) / tanH + depth,
            Math.abs(p.dot(up)) / tanV + depth
          );
        }
        let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
        for (const point of points) {
          const p = point.clone().sub(center);
          const depth = dist - p.dot(toCamera);
          const x = p.dot(right) / depth;
          const y = p.dot(up) / depth;
          [x0, x1, y0, y1] = [Math.min(x0, x), Math.max(x1, x), Math.min(y0, y), Math.max(y1, y)];
        }
        center
          .addScaledVector(right, ((x0 + x1) / 2) * dist)
          .addScaledVector(up, ((y0 + y1) / 2) * dist);
      }
      return { camera: cam, center: center.toArray(), dist };
    },
    render(view: View, tint: string | null, plateLift: number | null): Record<Theme, string> {
      const s = scene();
      // The preview colour drives both the colour and a faint emissive glow;
      // tinting the colour alone leaves a grey glow that washes it out.
      const tinted: [Tintable, number, number | null][] = [];
      if (tint) {
        s.traverse((o) => {
          if (!isMesh(o) || o.renderOrder >= 2) return;
          for (const m of materialsOf(o) as Tintable[]) {
            if (!m.color) continue;
            const glow = m.emissive && m.emissive.getHex() !== 0 ? m.emissive.getHex() : null;
            tinted.push([m, m.color.getHex(), glow]);
            m.color.set(tint);
            if (glow !== null) m.emissive?.set(tint);
          }
        });
      }
      const saved = {
        pos: camera.position.clone(),
        up: camera.up.clone(),
        q: camera.quaternion.clone(),
        fov: camera.fov,
        aspect: camera.aspect,
      };
      const canvas = renderer.domElement;
      const center = vec(...view.center);
      camera.fov = view.camera.fov;
      camera.aspect = canvas.width / canvas.height;
      camera.position.copy(center).addScaledVector(axes(view.camera).toCamera, view.dist);
      camera.up.set(0, 0, 1);
      camera.lookAt(center);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld(true);
      const clearAlpha = renderer.getClearAlpha();
      const background = s.background;
      s.background = null;
      renderer.setClearAlpha(0);
      // A curved face carries a feature edge per facet seam; at card size those
      // pack into a black patch, so clips draw the edges faint.
      const edges: [Material, number, boolean][] = [];
      // Plate edges set their own opacity on each draw.
      const lines: [{ onBeforeRender: unknown }, unknown][] = [];
      s.traverse((o) => {
        if (!isLines(o) || o.renderOrder !== 1) return;
        const line: { onBeforeRender: unknown } = o;
        lines.push([line, line.onBeforeRender]);
        line.onBeforeRender = () => {};
        for (const m of materialsOf(o)) {
          edges.push([m, m.opacity, m.transparent]);
          m.transparent = true;
          m.opacity = EDGE_OPACITY;
          m.needsUpdate = true;
        }
      });
      const hemi = hemisphere();
      const ground = hemi.groundColor.clone();
      // Composite in the same task as the render: the drawing buffer is not preserved.
      const out = withHidden(s, plateLift, () => {
        const frames: Record<string, string> = {};
        for (const [theme, color] of Object.entries(surfaces) as [Theme, string][]) {
          hemi.groundColor.set(THREE_COLORS[theme].groundBounce);
          renderer.render(s, camera);
          frames[theme] = onSurface(canvas, color);
        }
        return frames;
      });
      hemi.groundColor.copy(ground);
      for (const [material, hex, glow] of tinted) {
        material.color?.setHex(hex);
        if (glow !== null) material.emissive?.setHex(glow);
      }
      for (const [line, onBeforeRender] of lines) line.onBeforeRender = onBeforeRender;
      for (const [material, opacity, transparent] of edges) {
        material.opacity = opacity;
        material.transparent = transparent;
        material.needsUpdate = true;
      }
      renderer.setClearAlpha(clearAlpha);
      s.background = background;
      camera.position.copy(saved.pos);
      camera.up.copy(saved.up);
      camera.quaternion.copy(saved.q);
      camera.fov = saved.fov;
      camera.aspect = saved.aspect;
      camera.updateProjectionMatrix();
      return out;
    },
    async blend(a: Record<Theme, string>, b: Record<Theme, string>, t: number) {
      const out: Record<string, string> = {};
      for (const theme of Object.keys(a) as Theme[]) {
        const [ia, ib] = await Promise.all([load(a[theme]), load(b[theme])]);
        const c = document.createElement('canvas');
        c.width = ia.naturalWidth;
        c.height = ia.naturalHeight;
        const g = c.getContext('2d');
        if (!g) throw new Error('no 2d context');
        g.drawImage(ia, 0, 0);
        g.globalAlpha = t;
        g.drawImage(ib, 0, 0, c.width, c.height);
        out[theme] = c.toDataURL('image/png');
      }
      return out;
    },
  };
}
