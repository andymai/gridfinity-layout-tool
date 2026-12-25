/**
 * Openers for the bin designer and the baseplate generator. Each loads the
 * route, sets the state a shot needs through the app's own stores, and waits
 * for the exact build, so the first recorded frame shows the finished part.
 */

import type { Locator, Page } from '@playwright/test';
import { layoutFile } from '../fixtures';
import type { FixtureLayout } from '../fixtures';
import { label } from '../labels';
import { union } from '../session';
import type { DocsSession, Rect } from '../session';

export type Params = Record<string, unknown>;

export const designerReady = (page: Page): Locator =>
  page.getByRole('button', {
    name: label('common.increaseAria', { what: label('common.height') }),
  });

/**
 * The bin designer on a new design named `name`, with `params` merged into
 * the defaults all the way down, so a shot names only what it changes.
 */
export async function openDesigner(s: DocsSession, name: string, params: Params): Promise<void> {
  await s.open('/designer', designerReady);
  await setDesign(s, name, params);
}

export async function setDesign(s: DocsSession, name: string, params: Params): Promise<void> {
  await s.page.evaluate(
    async ([n, p]) => {
      const { useDesignerStore } = (await import(
        '/src/features/bin-designer/store/designer.ts' satisfies string
      )) as {
        useDesignerStore: {
          getState(): {
            newDesign(kind: 'bin'): void;
            setParams(params: Params): void;
            setDesignName(name: string): void;
          };
        };
      };
      const { DEFAULT_BIN_PARAMS } = (await import(
        '/src/features/bin-designer/constants/defaults.ts' satisfies string
      )) as { DEFAULT_BIN_PARAMS: Params };
      const isRecord = (x: unknown): x is Params =>
        typeof x === 'object' && x !== null && !Array.isArray(x);
      const deepMerge = (d: unknown, v: unknown): unknown => {
        if (!isRecord(d) || !isRecord(v)) return v;
        const out: Params = { ...d };
        for (const [k, x] of Object.entries(v)) out[k] = deepMerge(d[k], x);
        return out;
      };
      const store = useDesignerStore.getState();
      store.newDesign('bin');
      // The store freezes what it holds, and some setters write into their input.
      store.setParams(structuredClone(deepMerge(DEFAULT_BIN_PARAMS, p)) as Params);
      store.setDesignName(n);
    },
    [name, params] as const
  );
  await s.ui.waitBuilt();
  await s.dismissToasts();
}

export const baseplateReady = (page: Page): Locator =>
  page.getByRole('tab', { name: label('toolSwitcher.baseplateGenerator'), selected: true });

/** The baseplate generator on `layout`, the drawer it follows, once its plate is built. */
export async function openBaseplate(s: DocsSession, layout: FixtureLayout): Promise<void> {
  await s.open('/baseplate', baseplateReady);
  await s.importLayouts([layoutFile(layout)], baseplateReady);
  await waitBaseplate(s);
}

/** Waits off camera for the plate (every piece, when it splits), then lets the page paint. */
export async function waitBaseplate(s: DocsSession): Promise<void> {
  await s.page.waitForTimeout(300);
  for (let i = 0; ; i++) {
    const status = await s.page.evaluate(async () => {
      const { useBaseplatePageStore } = (await import(
        '/src/features/baseplate/store/baseplatePageStore.ts' satisfies string
      )) as {
        useBaseplatePageStore: {
          getState(): { generation: { status: string }; splitProgress: unknown };
        };
      };
      const st = useBaseplatePageStore.getState();
      return st.splitProgress ? 'generating' : st.generation.status;
    });
    if (status === 'complete') break;
    if (status === 'error') throw new Error('baseplate generation failed');
    if (i >= 600) throw new Error('baseplate did not finish within 90 s');
    await s.ui.warm(2);
    await s.page.waitForTimeout(150);
  }
  await s.page.waitForTimeout(600);
  await s.ui.warm(12);
  await s.dismissToasts();
}

/**
 * The screen box (CSS px) of the generated part in the 3D preview: the
 * corners of each built mesh's bounds, projected through the camera the
 * preview last rendered with. Text, floor and overlays have too few
 * triangles to count, so labels on the floor do not widen the box.
 */
export async function partBox(s: DocsSession): Promise<Rect> {
  return s.page.evaluate(() => {
    type V = {
      x: number;
      y: number;
      z: number;
      set(x: number, y: number, z: number): V;
      applyMatrix4(m: unknown): V;
      project(c: unknown): V;
      clone(): V;
    };
    type Obj = {
      visible: boolean;
      parent: Obj | null;
      isMesh?: boolean;
      matrixWorld: unknown;
      geometry?: {
        index: { count: number } | null;
        attributes: { position?: { count: number } };
        computeBoundingBox(): void;
        boundingBox: { min: V; max: V } | null;
      };
      traverse(fn: (o: Obj) => void): void;
      updateMatrixWorld(force: boolean): void;
    };
    const w = window as unknown as { __docsScene?: Obj; __docsCamera?: { position: V } };
    const camera = w.__docsCamera;
    const scene = w.__docsScene;
    if (!camera || !scene) throw new Error('the preview never rendered');
    const canvas = document.querySelector('canvas');
    if (!canvas) throw new Error('no canvas');
    const r = canvas.getBoundingClientRect();
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    scene.updateMatrixWorld(true);
    scene.traverse((o) => {
      if (!o.isMesh || !o.geometry) return;
      for (let p: Obj | null = o; p; p = p.parent) if (!p.visible) return;
      const triangles = (o.geometry.index?.count ?? o.geometry.attributes.position?.count ?? 0) / 3;
      if (triangles < 200) return;
      o.geometry.computeBoundingBox();
      const b = o.geometry.boundingBox;
      if (!b || !Number.isFinite(b.min.x)) return;
      for (const x of [b.min.x, b.max.x])
        for (const y of [b.min.y, b.max.y])
          for (const z of [b.min.z, b.max.z]) {
            const v = camera.position
              .clone()
              .set(x, y, z)
              .applyMatrix4(o.matrixWorld)
              .project(camera);
            const sx = r.left + ((v.x + 1) / 2) * r.width;
            const sy = r.top + ((1 - v.y) / 2) * r.height;
            [x0, y0, x1, y1] = [
              Math.min(x0, sx),
              Math.min(y0, sy),
              Math.max(x1, sx),
              Math.max(y1, sy),
            ];
          }
    });
    if (!Number.isFinite(x0)) throw new Error('no built part in the preview');
    return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
  });
}

/**
 * Off camera: saves a bin design to the library on the open page, its params
 * merged into the defaults, and returns its id. The store port also lists it in
 * the registry, where the layout finds a linked bin's design.
 */
export async function saveLibraryDesign(
  s: DocsSession,
  name: string,
  params: Params
): Promise<string> {
  return s.page.evaluate(
    async ([n, p]) => {
      type Saved = { ok: boolean; value?: { id: string; name: string; updatedAt: string } };
      const { getDesignStorePort } = (await import(
        '/src/core/storage/designStorePort.ts' satisfies string
      )) as {
        getDesignStorePort: () => {
          saveDesign(input: object): Promise<Saved>;
        } | null;
      };
      const { DEFAULT_BIN_PARAMS } = (await import(
        '/src/features/bin-designer/constants/defaults.ts' satisfies string
      )) as { DEFAULT_BIN_PARAMS: Params };
      const isRecord = (x: unknown): x is Params =>
        typeof x === 'object' && x !== null && !Array.isArray(x);
      const deepMerge = (d: unknown, v: unknown): unknown => {
        if (!isRecord(d) || !isRecord(v)) return v;
        const out: Params = { ...d };
        for (const [k, x] of Object.entries(v)) out[k] = deepMerge(d[k], x);
        return out;
      };
      const port = getDesignStorePort();
      if (!port) throw new Error('no design store on this page');
      const params = deepMerge(DEFAULT_BIN_PARAMS, p) as Params;
      const res = await port.saveDesign({
        name: n,
        params,
        thumbnail: null,
        exportFileNameConfig: null,
      });
      if (!res.ok || !res.value) throw new Error(`could not save design ${n}`);
      return res.value.id;
    },
    [name, params] as const
  );
}

/** The bar at the top right of a 3D preview. */
export const viewBar = (s: DocsSession): Locator =>
  s.page.getByRole('toolbar', { name: label('previewBar.viewTools') });

type ViewMenuKey = 'previewBar.views' | 'previewBar.display' | 'previewBar.takeApart';

export const viewMenuButton = (s: DocsSession, key: ViewMenuKey): Locator =>
  viewBar(s).getByRole('button', { name: label(key), exact: true });

/** Off camera: opens a menu of the bar and returns its box once it is under its button. */
async function openViewMenu(s: DocsSession, key: ViewMenuKey): Promise<Rect> {
  const button = viewMenuButton(s, key);
  const menu = viewMenu(s, key);
  await s.ui.preClick(button);
  const { y } = await s.box(button);
  // A menu starts in the top left corner of the page. It moves when React runs
  // its effects, which takes real time and not steps of the clock.
  const end = Date.now() + 8000;
  while ((await s.box(menu)).y < y) {
    if (Date.now() > end) throw new Error(`the menu ${key} did not move under its button`);
    await s.ui.warm(2);
    await s.page.waitForTimeout(20);
  }
  await s.ui.warm(20);
  return s.box(menu);
}

/** Off camera: opens a menu of the bar and closes it again, to frame it. */
export async function viewMenuBox(s: DocsSession, key: ViewMenuKey): Promise<Rect> {
  const button = viewMenuButton(s, key);
  const menu = await openViewMenu(s, key);
  const box = union(await s.box(button), menu);
  // With the mouse: after a key, the button and the menu show focus rings.
  await s.ui.preClick(button);
  await s.ui.warm(30);
  return box;
}

export const viewMenu = (s: DocsSession, key: ViewMenuKey): Locator =>
  s.page.getByRole('dialog', { name: label(key), exact: true });

export interface ApartSlider {
  readonly slider: Locator;
  /** The open menu. */
  readonly menu: Rect;
  /** A point on the track, from 0 at its left end to 1 at its right end. */
  readonly at: (share: number) => [number, number];
}

/** Off camera: opens Take apart, and finds one of its sliders there. */
export async function openApartSlider(
  s: DocsSession,
  key:
    | 'baseplate.stackPrint.separationSlider'
    | 'binDesigner.preview.feetDetachSlider'
    | 'binDesigner.preview.lidExplodeSlider'
): Promise<ApartSlider> {
  const menu = await openViewMenu(s, 'previewBar.takeApart');
  const slider = viewMenu(s, 'previewBar.takeApart').getByRole('slider', { name: label(key) });
  const track = await s.box(slider);
  // Half a pixel in, so a press at either end still lands on the track.
  const at = (share: number): [number, number] => [
    track.x + 0.5 + share * (track.width - 1),
    track.y + track.height / 2,
  ];
  return { slider, menu, at };
}

const VIEW_KEYS = { front: '1', side: '2', top: '3', corner: '4' } as const;

/** Off camera: turns a 3D preview with its shortcut, which a focused field would take. */
export async function turnTo(s: DocsSession, view: keyof typeof VIEW_KEYS): Promise<void> {
  await s.page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });
  await s.page.keyboard.press(VIEW_KEYS[view]);
  await s.ui.warm(40);
}
