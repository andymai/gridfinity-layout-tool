/**
 * Generates the committed SEO/marketing images: in-page landing screenshots
 * (public/images/landing/) and per-page Open Graph cards (public/og/).
 *
 * App screenshots need the real app (WebGL + WASM kernels), so this drives a
 * dev server with Playwright — same workflow as gen-example-thumbnails:
 * run `pnpm run dev` separately, then `pnpm run gen:seo-images`.
 * Set BASE_URL if the dev server is not on the default port.
 *
 * Layout-planner shots are seeded through localStorage (library index +
 * layout payload) so the grid shows a realistic, labeled, color-coded drawer
 * instead of an empty grid. Designer renders go through the dev-only
 * `?devThumbnails=1` route, which accepts either a gallery `example` id or
 * arbitrary partial params as base64 JSON (`params=`).
 */

import { chromium } from '@playwright/test';
import type { Browser, BrowserContextOptions, Page } from '@playwright/test';
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import en from '../src/i18n/locales/en';
import type * as ToastModule from '../src/core/store/toast';
import type * as BaseplatePageStoreModule from '../src/features/baseplate/store/baseplatePageStore';

const BASE = process.env.BASE_URL ?? 'http://localhost:5173';
const LANDING_OUT = resolve(process.cwd(), 'public/images/landing');
const OG_OUT = resolve(process.cwd(), 'public/og');
const SERP_OUT = resolve(process.cwd(), 'public/images/serp');
const MANIFEST_OUT = resolve(process.cwd(), 'public/screenshots');

const SHOT_VIEWPORT = { width: 1200, height: 675 };
const OG_VIEWPORT = { width: 1200, height: 630 };
// Square, and wide enough for Discover's 1200px floor. Kept in sync with
// SERP_THUMBNAIL_PX in scripts/build-content.ts, which declares these
// dimensions in the ImageObject.
const SERP_VIEWPORT = { width: 1200, height: 1200 };
const SHOT_FRAME: BrowserContextOptions = { viewport: SHOT_VIEWPORT, deviceScaleFactor: 2 };

// ---------------------------------------------------------------------------
// Seeded layouts
// ---------------------------------------------------------------------------

interface SeedBin {
  x: number;
  y: number;
  width: number;
  depth: number;
  label: string;
  category: string;
}

interface SeedLayout {
  name: string;
  layerName: string;
  drawer: { width: number; depth: number; height: number };
  categories: Array<{ id: string; name: string; color: string }>;
  bins: SeedBin[];
}

const TOOL_DRAWER: SeedLayout = {
  name: 'Tool Drawer',
  layerName: 'Layer 1',
  drawer: { width: 14, depth: 11, height: 10 },
  categories: [
    { id: 'cat-drivers', name: 'Drivers & Bits', color: '#38bdf8' },
    { id: 'cat-cutting', name: 'Cutting', color: '#f87171' },
    { id: 'cat-measuring', name: 'Measuring', color: '#4ade80' },
    { id: 'cat-grip', name: 'Grip & Torque', color: '#fbbf24' },
    { id: 'cat-misc', name: 'Misc', color: '#e2e8f0' },
  ],
  bins: [
    { x: 0, y: 9, width: 7, depth: 2, label: 'Wrenches', category: 'cat-grip' },
    { x: 7, y: 9, width: 7, depth: 2, label: 'Files', category: 'cat-cutting' },
    { x: 0, y: 7, width: 6, depth: 2, label: 'Calipers', category: 'cat-measuring' },
    { x: 6, y: 7, width: 5, depth: 2, label: 'Hex Keys', category: 'cat-drivers' },
    { x: 11, y: 7, width: 3, depth: 2, label: 'Hex Bits', category: 'cat-drivers' },
    { x: 0, y: 5, width: 6, depth: 2, label: 'Screwdrivers', category: 'cat-drivers' },
    { x: 6, y: 5, width: 4, depth: 2, label: 'Drill Bits', category: 'cat-drivers' },
    { x: 10, y: 5, width: 4, depth: 2, label: 'Cutters', category: 'cat-cutting' },
    { x: 0, y: 3, width: 6, depth: 2, label: 'Pliers', category: 'cat-grip' },
    { x: 6, y: 3, width: 4, depth: 2, label: 'Markers', category: 'cat-misc' },
    { x: 10, y: 3, width: 4, depth: 2, label: 'Utility Knives', category: 'cat-cutting' },
    { x: 0, y: 0, width: 4, depth: 3, label: 'Squares', category: 'cat-measuring' },
    { x: 4, y: 0, width: 3, depth: 3, label: 'Tape', category: 'cat-misc' },
    { x: 7, y: 0, width: 3, depth: 3, label: 'Sockets', category: 'cat-grip' },
    { x: 10, y: 0, width: 4, depth: 3, label: 'Misc', category: 'cat-misc' },
  ],
};

const KITCHEN_DRAWER: SeedLayout = {
  name: 'Kitchen Drawer',
  layerName: 'Layer 1',
  drawer: { width: 12, depth: 10, height: 6 },
  categories: [
    { id: 'cat-serving', name: 'Serving', color: '#fbbf24' },
    { id: 'cat-cutlery', name: 'Cutlery', color: '#4ade80' },
    { id: 'cat-junk', name: 'Junk Drawer', color: '#f87171' },
    { id: 'cat-utensils', name: 'Utensils', color: '#38bdf8' },
  ],
  bins: [
    { x: 0, y: 7, width: 7, depth: 3, label: 'Spatulas', category: 'cat-utensils' },
    { x: 7, y: 7, width: 5, depth: 3, label: 'Openers', category: 'cat-junk' },
    { x: 0, y: 1, width: 2, depth: 6, label: 'Forks', category: 'cat-cutlery' },
    { x: 2, y: 1, width: 2, depth: 6, label: 'Knives', category: 'cat-cutlery' },
    { x: 4, y: 1, width: 2, depth: 6, label: 'Spoons', category: 'cat-cutlery' },
    { x: 6, y: 1, width: 2, depth: 6, label: 'Serving Spoons', category: 'cat-serving' },
    { x: 8, y: 2, width: 2, depth: 5, label: 'Teaspoons', category: 'cat-cutlery' },
    { x: 10, y: 0, width: 2, depth: 7, label: 'Chopsticks', category: 'cat-utensils' },
    { x: 0, y: 0, width: 4, depth: 1, label: 'Clips', category: 'cat-junk' },
    { x: 4, y: 0, width: 4, depth: 1, label: 'Ties', category: 'cat-junk' },
    { x: 8, y: 0, width: 2, depth: 2, label: 'Batteries', category: 'cat-junk' },
  ],
};

// Deeper than wide, so it fills a phone screen in portrait.
const DESK_DRAWER: SeedLayout = {
  name: 'Desk Drawer',
  layerName: 'Layer 1',
  drawer: { width: 8, depth: 9, height: 6 },
  categories: [
    { id: 'cat-writing', name: 'Writing', color: '#fbbf24' },
    { id: 'cat-cutting', name: 'Cutting', color: '#f87171' },
    { id: 'cat-office', name: 'Office', color: '#4ade80' },
    { id: 'cat-tech', name: 'Tech', color: '#38bdf8' },
  ],
  bins: [
    { x: 0, y: 8, width: 8, depth: 1, label: 'Rulers', category: 'cat-cutting' },
    { x: 0, y: 6, width: 6, depth: 2, label: 'Scissors', category: 'cat-cutting' },
    { x: 6, y: 6, width: 2, depth: 2, label: 'USB', category: 'cat-tech' },
    { x: 0, y: 4, width: 5, depth: 2, label: 'Pencils', category: 'cat-writing' },
    { x: 5, y: 4, width: 3, depth: 2, label: 'Tape', category: 'cat-office' },
    { x: 0, y: 2, width: 4, depth: 2, label: 'Pens', category: 'cat-writing' },
    { x: 4, y: 2, width: 4, depth: 2, label: 'Cables', category: 'cat-tech' },
    { x: 0, y: 0, width: 2, depth: 2, label: 'Erasers', category: 'cat-writing' },
    { x: 2, y: 0, width: 2, depth: 2, label: 'Clips', category: 'cat-office' },
    { x: 4, y: 0, width: 2, depth: 2, label: 'Pins', category: 'cat-office' },
    { x: 6, y: 0, width: 2, depth: 2, label: 'Notes', category: 'cat-writing' },
  ],
};

// ---------------------------------------------------------------------------
// Languages
// ---------------------------------------------------------------------------

type ShotLocale = 'en' | 'de' | 'nl' | 'fr' | 'es';
type UiKey = keyof typeof en;

/** The app's own text, so that a click finds its button in every language. */
function uiText(locale: ShotLocale, key: UiKey): string {
  if (locale === 'en') return en[key];
  const file = resolve(process.cwd(), `src/i18n/locales/${locale}.json`);
  const text = (JSON.parse(readFileSync(file, 'utf8')) as Record<string, string | undefined>)[key];
  if (!text) throw new Error(`${locale}.json has no text for ${key}`);
  return text;
}

/** A name with no translation stops the run, so no English word slips into a picture. */
function translateSeed(
  seed: SeedLayout,
  names: Readonly<Record<string, string | undefined>>
): SeedLayout {
  const swap = (name: string): string => {
    const translated = names[name];
    if (!translated) throw new Error(`no translation for "${name}" in ${seed.name}`);
    return translated;
  };
  return {
    name: swap(seed.name),
    layerName: swap(seed.layerName),
    drawer: seed.drawer,
    categories: seed.categories.map((c) => ({ ...c, name: swap(c.name) })),
    bins: seed.bins.map((b) => ({ ...b, label: swap(b.label) })),
  };
}

interface LocalizedShots {
  locale: Exclude<ShotLocale, 'en'>;
  toolDrawer: SeedLayout;
  designName: string;
  /** Under LANDING_OUT, named with the words that people search for. */
  files: { planner: string; designer: string; baseplate: string };
}

const LOCALIZED_SHOTS: LocalizedShots[] = [
  {
    locale: 'de',
    toolDrawer: translateSeed(TOOL_DRAWER, {
      'Tool Drawer': 'Werkzeugschublade',
      'Layer 1': 'Ebene 1',
      'Drivers & Bits': 'Schrauben & Bohren',
      Cutting: 'Schneiden',
      Measuring: 'Messen',
      'Grip & Torque': 'Greifen & Drehen',
      Misc: 'Sonstiges',
      Wrenches: 'Schraubenschlüssel',
      Files: 'Feilen',
      Calipers: 'Messschieber',
      'Hex Keys': 'Inbusschlüssel',
      'Hex Bits': 'Bits',
      Screwdrivers: 'Schraubendreher',
      'Drill Bits': 'Bohrer',
      Cutters: 'Seitenschneider',
      Pliers: 'Zangen',
      Markers: 'Marker',
      'Utility Knives': 'Cuttermesser',
      Squares: 'Winkel',
      Tape: 'Klebeband',
      Sockets: 'Stecknüsse',
    }),
    designName: 'Sortierbox',
    files: {
      planner: 'gridfinity-schubladenplaner.png',
      designer: 'gridfinity-box-generator.png',
      baseplate: 'gridfinity-grundplatten-generator.png',
    },
  },
  {
    locale: 'nl',
    toolDrawer: translateSeed(TOOL_DRAWER, {
      'Tool Drawer': 'Gereedschapslade',
      'Layer 1': 'Laag 1',
      'Drivers & Bits': 'Schroeven & boren',
      Cutting: 'Snijden',
      Measuring: 'Meten',
      'Grip & Torque': 'Grijpen & draaien',
      Misc: 'Overig',
      Wrenches: 'Steeksleutels',
      Files: 'Vijlen',
      Calipers: 'Schuifmaat',
      'Hex Keys': 'Inbussleutels',
      'Hex Bits': 'Bits',
      Screwdrivers: 'Schroevendraaiers',
      'Drill Bits': 'Boren',
      Cutters: 'Kniptangen',
      Pliers: 'Tangen',
      Markers: 'Stiften',
      'Utility Knives': 'Afbreekmessen',
      Squares: 'Winkelhaken',
      Tape: 'Tape',
      Sockets: 'Doppen',
    }),
    designName: 'Sorteerbakje',
    files: {
      planner: 'gridfinity-lade-planner.png',
      designer: 'gridfinity-bakje-generator.png',
      baseplate: 'gridfinity-basisplaat-generator.png',
    },
  },
  {
    locale: 'fr',
    toolDrawer: translateSeed(TOOL_DRAWER, {
      'Tool Drawer': 'Tiroir à outils',
      'Layer 1': 'Couche 1',
      'Drivers & Bits': 'Visser & percer',
      Cutting: 'Couper',
      Measuring: 'Mesurer',
      'Grip & Torque': 'Serrer & tourner',
      Misc: 'Divers',
      Wrenches: 'Clés plates',
      Files: 'Limes',
      Calipers: 'Pied à coulisse',
      'Hex Keys': 'Clés Allen',
      'Hex Bits': 'Embouts',
      Screwdrivers: 'Tournevis',
      'Drill Bits': 'Forets',
      Cutters: 'Pinces coupantes',
      Pliers: 'Pinces',
      Markers: 'Marqueurs',
      'Utility Knives': 'Cutters',
      Squares: 'Équerres',
      Tape: 'Ruban adhésif',
      Sockets: 'Douilles',
    }),
    designName: 'Bac de tri',
    files: {
      planner: 'gridfinity-planificateur-tiroir.png',
      designer: 'gridfinity-generateur-bac.png',
      baseplate: 'gridfinity-generateur-plaque-de-base.png',
    },
  },
  {
    locale: 'es',
    toolDrawer: translateSeed(TOOL_DRAWER, {
      'Tool Drawer': 'Cajón de herramientas',
      'Layer 1': 'Capa 1',
      'Drivers & Bits': 'Atornillar y taladrar',
      Cutting: 'Cortar',
      Measuring: 'Medir',
      'Grip & Torque': 'Sujetar y girar',
      Misc: 'Varios',
      Wrenches: 'Llaves fijas',
      Files: 'Limas',
      Calipers: 'Calibre',
      'Hex Keys': 'Llaves Allen',
      'Hex Bits': 'Puntas',
      Screwdrivers: 'Destornilladores',
      'Drill Bits': 'Brocas',
      Cutters: 'Alicates de corte',
      Pliers: 'Alicates',
      Markers: 'Rotuladores',
      'Utility Knives': 'Cúteres',
      Squares: 'Escuadras',
      Tape: 'Cinta',
      Sockets: 'Vasos',
    }),
    designName: 'Organizador',
    files: {
      planner: 'gridfinity-planificador-cajon.png',
      designer: 'gridfinity-generador-contenedor.png',
      baseplate: 'gridfinity-generador-placa-base.png',
    },
  },
];

async function captureLocalizedShots(browser: Browser, shots: LocalizedShots): Promise<void> {
  const { locale, toolDrawer, designName, files } = shots;
  const out = (name: string): string => resolve(LANDING_OUT, name);
  await capturePlanner(browser, toolDrawer, out(files.planner), SHOT_FRAME, locale);
  await captureDesigner(browser, out(files.designer), SHOT_FRAME, designName, locale);
  await captureBaseplate(browser, out(files.baseplate), SHOT_FRAME, toolDrawer, locale);
}

function buildLayoutPayload(seed: SeedLayout): object {
  return {
    version: '1.0',
    name: seed.name,
    drawer: seed.drawer,
    printBedSize: 350,
    gridUnitMm: 42,
    heightUnitMm: 7,
    categories: seed.categories,
    layers: [{ id: 'layer-1', name: seed.layerName, height: 3 }],
    bins: seed.bins.map((b, i) => ({
      id: `bin-${i + 1}`,
      layerId: 'layer-1',
      x: b.x,
      y: b.y,
      width: b.width,
      depth: b.depth,
      height: 3,
      category: b.category,
      label: b.label,
      notes: '',
    })),
  };
}

/**
 * Seed localStorage before the app boots: library index + layout payload +
 * settings + onboarding flags. IndexedDB is empty in a fresh context, so the
 * app falls back to these localStorage copies on init.
 */
async function seedPlannerPage(
  page: Page,
  seed: SeedLayout,
  theme: 'dark' | 'light',
  locale: ShotLocale = 'en'
): Promise<void> {
  const layoutId = 'seo-screenshot-layout';
  await page.addInitScript(
    ({ id, layout, settings }) => {
      try {
        const now = Date.now();
        window.localStorage.setItem(
          'gridfinity-library-v1',
          JSON.stringify({
            version: '1.0',
            activeLayoutId: id,
            settings: {},
            entries: [
              { id, name: (layout as { name: string }).name, createdAt: now, modifiedAt: now },
            ],
          })
        );
        window.localStorage.setItem(`gridfinity-layout-${id}`, JSON.stringify(layout));
        window.localStorage.setItem('gridfinity-settings-v1', JSON.stringify(settings));
        window.localStorage.setItem('gridfinity-onboarding-welcome-seen', 'true');
        window.localStorage.setItem('gridfinity-preview-snow', 'off');
        window.localStorage.setItem('gridfinity-onboarding-draw-tutorial-seen', 'true');
        window.localStorage.setItem('gridfinity-onboarding-sidebar-pulse-dismissed', 'true');
        window.localStorage.setItem('gridfinity-onboarding-chose-blank', 'true');
      } catch (e) {
        console.error('[gen-seo-images] localStorage seed failed', e);
      }
    },
    {
      id: layoutId,
      layout: buildLayoutPayload(seed),
      settings: { theme, locale, dismissedHints: ['model-parts'] },
    }
  );
}

async function capturePlanner(
  browser: Browser,
  seed: SeedLayout,
  outFile: string,
  frame: BrowserContextOptions = SHOT_FRAME,
  locale: ShotLocale = 'en'
): Promise<void> {
  const page = await browser.newPage(frame);
  try {
    await seedPlannerPage(page, seed, 'dark', locale);
    await page.goto(BASE);
    await page.waitForFunction(
      (count) => document.querySelectorAll('[data-bin-id]').length >= count,
      seed.bins.length,
      { timeout: 30000 }
    );
    // Let fonts, thumbnails, and layout transitions settle.
    await page.waitForTimeout(1500);
    writeFileSync(outFile, await page.screenshot({ type: 'png' }));
    console.log(`wrote ${outFile}`);
  } finally {
    await page.close();
  }
}

// ---------------------------------------------------------------------------
// Designer renders (dev thumbnail route)
// ---------------------------------------------------------------------------

const BIT_ORGANIZER_PARAMS = {
  width: 3,
  depth: 2,
  height: 3,
  inserts: Array.from({ length: 18 }, (_, i) => {
    const col = i % 6;
    const row = Math.floor(i / 6);
    return {
      id: `seo-hex-${i}`,
      templateId: null,
      shape: 'hexagon',
      x: 17.05 + col * 16,
      y: 17.05 + row * 19,
      width: 9,
      depth: 9,
      cutDepth: 10,
      rotation: 0,
      cornerRadius: 0,
      label: '',
    };
  }),
};

interface RenderSpec {
  outFile: string;
  query: string;
  theme: 'dark' | 'light';
  zoomSteps: number;
}

async function captureDesignerRender(browser: Browser, spec: RenderSpec): Promise<void> {
  const page = await browser.newPage({ viewport: SHOT_VIEWPORT, deviceScaleFactor: 2 });
  try {
    await page.addInitScript((themeName) => {
      try {
        window.localStorage.setItem('gridfinity-settings-v1', JSON.stringify({ theme: themeName }));
      } catch (e) {
        console.error('[gen-seo-images] settings seed failed', e);
      }
    }, spec.theme);
    await page.goto(`${BASE}/?devThumbnails=1&${spec.query}`);
    await page.waitForFunction(
      () => (window as unknown as { __thumbnailReady?: boolean }).__thumbnailReady === true,
      null,
      { timeout: 120000 }
    );
    // Zoom in so the bin fills the frame — the iso preset leaves wide margins.
    await page.mouse.move(SHOT_VIEWPORT.width / 2, SHOT_VIEWPORT.height / 2);
    for (let i = 0; i < spec.zoomSteps; i++) {
      await page.mouse.wheel(0, -240);
      await page.waitForTimeout(120);
    }
    // Let orbit-control damping settle before sampling.
    await page.waitForTimeout(900);
    const canvas = page.locator('#dev-thumbnail-route canvas');
    writeFileSync(spec.outFile, await canvas.screenshot({ type: 'png' }));
    console.log(`wrote ${spec.outFile}`);
  } finally {
    await page.close();
  }
}

// ---------------------------------------------------------------------------
// Square SERP thumbnails
// ---------------------------------------------------------------------------

/**
 * Google crops the search-result thumbnail to a square from the center and
 * serves it around 92px, so a subject that reads at 1200x675 disappears here.
 * These shots are square at the source and framed tight, and they are nominated
 * per page through `primaryImageOfPage` in scripts/build-content.ts.
 *
 * They are deliberately not the OG cards: Google's guidance is to keep text out
 * of the image it picks for Search and Discover, and every card in public/og/
 * carries its headline.
 */
interface SerpSpec {
  outFile: string;
  query: string;
  zoomSteps: number;
}

async function captureSerpThumbnail(browser: Browser, spec: SerpSpec): Promise<void> {
  const page = await browser.newPage({ viewport: SERP_VIEWPORT, deviceScaleFactor: 1 });
  try {
    // The colored heroes render from featureColors, not the single-color
    // previewColor, so the body color rides along in the query as `body=`.
    await page.addInitScript(() => {
      try {
        window.localStorage.setItem('gridfinity-settings-v1', JSON.stringify({ theme: 'light' }));
      } catch (e) {
        console.error('[gen-seo-images] serp seed failed', e);
      }
    });
    await page.goto(`${BASE}/?devThumbnails=1&${spec.query}`);
    await page.waitForFunction(
      () => (window as unknown as { __thumbnailReady?: boolean }).__thumbnailReady === true,
      null,
      { timeout: 120000 }
    );

    await page.mouse.move(SERP_VIEWPORT.width / 2, SERP_VIEWPORT.height / 2);
    for (let i = 0; i < spec.zoomSteps; i++) {
      await page.mouse.wheel(0, -240);
      await page.waitForTimeout(120);
    }
    await page.waitForTimeout(900);

    // Drop the black outline pass last: it renders on demand, so anything that
    // schedules a later frame (orbit damping, the zoom above) would draw the
    // edges back in.
    const hidden = await page.evaluate(
      () =>
        (
          window as unknown as { __setEdgeVisibility?: (v: boolean) => number }
        ).__setEdgeVisibility?.(false) ?? 0
    );
    if (hidden === 0) {
      throw new Error(
        `${spec.outFile}: no edge overlays found — __setEdgeVisibility bridge is missing or the scene changed`
      );
    }

    const canvas = page.locator('#dev-thumbnail-route canvas');
    writeFileSync(spec.outFile, await canvas.screenshot({ type: 'png' }));
    console.log(`wrote ${spec.outFile}`);
  } finally {
    await page.close();
  }
}

// ---------------------------------------------------------------------------
// Baseplate maker screenshot
// ---------------------------------------------------------------------------

/**
 * The "Refining" status also clears when refinement fails, leaving the draft
 * preview up behind an error toast or an error overlay. Neither may be saved.
 */
async function baseplateFailure(page: Page): Promise<string | null> {
  return page.evaluate(async () => {
    const { useBaseplatePageStore } = (await import(
      '/src/features/baseplate/store/baseplatePageStore.ts' satisfies string
    )) as typeof BaseplatePageStoreModule;
    const { useToastStore } = (await import(
      '/src/core/store/toast.ts' satisfies string
    )) as typeof ToastModule;
    const state = useBaseplatePageStore.getState();
    const meshErrors = [state.generation.mesh, ...state.pieceMeshes.map((p) => p.mesh)]
      .map((mesh) => mesh?.error ?? null)
      .filter((error): error is string => error !== null);
    const errorToasts = useToastStore
      .getState()
      .toasts.filter((t) => t.type === 'error')
      .map((t) => t.message);
    if (state.generation.status !== 'complete') return `status ${state.generation.status}`;
    return [...meshErrors, ...errorToasts][0] ?? null;
  });
}

async function captureBaseplate(
  browser: Browser,
  outFile: string,
  frame: BrowserContextOptions = SHOT_FRAME,
  seed: SeedLayout = TOOL_DRAWER,
  locale: ShotLocale = 'en'
): Promise<void> {
  const page = await browser.newPage(frame);
  const label = (key: UiKey): string => uiText(locale, key);
  try {
    await seedPlannerPage(page, seed, 'dark', locale);
    await page.goto(`${BASE}/baseplate`);
    await page.waitForSelector('canvas', { timeout: 60000 });
    // A 3D assembled iso view with magnet holes reads better than the
    // default top-down exploded view.
    const magnetSwitch = page.getByRole('switch', {
      name: label('baseplate.magnetHoles'),
      exact: true,
    });
    if ((await magnetSwitch.count()) > 0) await magnetSwitch.click();
    await page.getByRole('button', { name: label('previewBar.takeApart'), exact: true }).click();
    await page.getByRole('radio', { name: label('previewBar.together'), exact: true }).click();
    await page.getByRole('button', { name: label('previewBar.views'), exact: true }).click();
    await page
      .getByRole('button', { name: new RegExp(`^${label('previewBar.corner')}( \\d)?$`) })
      .click();
    await page.keyboard.press('Escape');
    // Closing the menu puts the focus ring back on its button.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    // Baseplate preview generates via the worker; give it time to draw.
    await page.waitForTimeout(15000);
    await page.waitForFunction(
      (refining) => !document.body.innerText.includes(refining),
      label('baseplate.computingGeometry').replace('...', ''),
      { timeout: 180000, polling: 500 }
    );
    const failure = await baseplateFailure(page);
    if (failure !== null) throw new Error(`${outFile}: baseplate did not finish (${failure})`);
    // The magnet switch click scrolls the settings panel down to it.
    await page.evaluate(() => {
      for (const el of document.querySelectorAll<HTMLElement>('*')) {
        if (el.scrollTop > 0) el.scrollTop = 0;
      }
    });
    await page.waitForTimeout(500);
    writeFileSync(outFile, await page.screenshot({ type: 'png' }));
    console.log(`wrote ${outFile}`);
  } finally {
    await page.close();
  }
}

// ---------------------------------------------------------------------------
// Named-drawer baseplates, opened through the drawer link the pages use
// ---------------------------------------------------------------------------

interface DrawerRender {
  slug: string;
  /** Interior mm as the content page links it, `WxD` or `WxDxH`. */
  drawer: string;
  name: string;
  /** Wheel steps toward the plate; long thin plates sit small in the iso preset. */
  zoomSteps: number;
}

const DRAWER_RENDERS: DrawerRender[] = [
  { slug: 'ikea-alex', drawer: '295x522', name: 'IKEA Alex drawer', zoomSteps: 4 },
  {
    slug: 'milwaukee-packout',
    drawer: '414x317.5x76',
    name: 'Milwaukee Packout drawer',
    zoomSteps: 0,
  },
  { slug: 'ikea-kallax', drawer: '273x304', name: 'IKEA Kallax drawer', zoomSteps: 3 },
  { slug: 'ikea-malm', drawer: '720x430', name: 'IKEA Malm drawer', zoomSteps: 1 },
  { slug: 'ikea-helmer', drawer: '231x388', name: 'IKEA Helmer drawer', zoomSteps: 4 },
];

async function captureDrawerBaseplate(browser: Browser, render: DrawerRender): Promise<void> {
  const page = await browser.newPage({ viewport: SHOT_VIEWPORT, deviceScaleFactor: 2 });
  try {
    await page.addInitScript(() => {
      try {
        window.localStorage.setItem('gridfinity-settings-v1', JSON.stringify({ theme: 'dark' }));
        window.localStorage.setItem('gridfinity-onboarding-welcome-seen', 'true');
        window.localStorage.setItem('gridfinity-onboarding-draw-tutorial-seen', 'true');
        window.localStorage.setItem('gridfinity-onboarding-sidebar-pulse-dismissed', 'true');
        window.localStorage.setItem('gridfinity-onboarding-chose-blank', 'true');
      } catch (e) {
        console.error('[gen-seo-images] localStorage seed failed', e);
      }
    });
    await page.goto(
      `${BASE}/baseplate?drawer=${render.drawer}&name=${encodeURIComponent(render.name)}`
    );
    await page.waitForSelector('canvas', { timeout: 60000 });
    await page.getByRole('button', { name: /Iso/ }).click();
    // The worker refines the split pieces one at a time behind a "Refining"
    // status; capture only once it clears, and fail rather than save a draft.
    const refining = (): boolean => document.body.innerText.includes('Refining');
    await page
      .waitForFunction(refining, undefined, { timeout: 60000, polling: 250 })
      .catch(() => {});
    await page.waitForFunction(() => !document.body.innerText.includes('Refining'), undefined, {
      timeout: 180000,
      polling: 500,
    });
    const failure = await baseplateFailure(page);
    if (failure !== null) throw new Error(`${render.slug}: baseplate did not finish (${failure})`);
    // Centre of the 3D view, right of the settings panel.
    await page.mouse.move(SHOT_VIEWPORT.width * 0.6, SHOT_VIEWPORT.height * 0.55);
    for (let i = 0; i < render.zoomSteps; i++) {
      await page.mouse.wheel(0, -240);
      await page.waitForTimeout(120);
    }
    await page.waitForTimeout(900);
    const outFile = resolve(LANDING_OUT, `drawer-${render.slug}-baseplate.png`);
    writeFileSync(outFile, await page.screenshot({ type: 'png' }));
    console.log(`wrote ${outFile}`);
  } finally {
    await page.close();
  }
}

// ---------------------------------------------------------------------------
// Web app manifest screenshots
// ---------------------------------------------------------------------------

// Each frame must produce the size declared in scripts/manifestScreenshots.ts:
// viewport times deviceScaleFactor. Its test fails on a mismatch.
const MANIFEST_WIDE: BrowserContextOptions = {
  viewport: { width: 1440, height: 810 },
  deviceScaleFactor: 4 / 3,
};
const MANIFEST_NARROW: BrowserContextOptions = {
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
};

interface DesignerStoreModule {
  useDesignerStore: {
    getState(): {
      newDesign(kind: 'bin'): void;
      setParams(params: unknown): void;
      setDesignName(name: string): void;
      generation: { status: string; isDraft: boolean };
    };
  };
}

async function captureDesigner(
  browser: Browser,
  outFile: string,
  frame: BrowserContextOptions,
  designName = 'Multicolor Organizer',
  locale: ShotLocale = 'en'
): Promise<void> {
  const page = await browser.newPage(frame);
  try {
    await page.addInitScript((shotLocale) => {
      window.localStorage.setItem(
        'gridfinity-settings-v1',
        JSON.stringify({
          theme: 'dark',
          locale: shotLocale,
          dismissedHints: ['designer-touch', 'model-parts'],
        })
      );
      window.localStorage.setItem('gridfinity-designer-quickstart-seen', 'true');
      window.localStorage.setItem('gridfinity-onboarding-welcome-seen', 'true');
      window.localStorage.setItem('gridfinity-preview-snow', 'off');
    }, locale);
    await page.goto(`${BASE}/designer`);
    await page.waitForSelector('canvas', { timeout: 60000 });
    await page.evaluate(async (name) => {
      const { useDesignerStore } = (await import(
        '/src/features/bin-designer/store/designer.ts' satisfies string
      )) as DesignerStoreModule;
      const { HERO_EXAMPLES } = (await import(
        '/src/features/bin-designer/data/examples/heroes.ts' satisfies string
      )) as { HERO_EXAMPLES: Array<{ id: string; params: unknown }> };
      const hero = HERO_EXAMPLES.find((e) => e.id === 'hero-multicolor-organizer');
      if (!hero) throw new Error('hero-multicolor-organizer example is missing');
      const store = useDesignerStore.getState();
      store.newDesign('bin');
      // The store freezes what it holds, and some setters write into their input.
      store.setParams(structuredClone(hero.params));
      store.setDesignName(name);
    }, designName);
    for (let i = 0; ; i++) {
      const status = await page.evaluate(async () => {
        const { useDesignerStore } = (await import(
          '/src/features/bin-designer/store/designer.ts' satisfies string
        )) as DesignerStoreModule;
        const g = useDesignerStore.getState().generation;
        return g.status === 'complete' && !g.isDraft ? 'built' : g.status;
      });
      if (status === 'built') break;
      if (status === 'error') throw new Error('designer generation failed');
      if (i >= 400) throw new Error('designer generation did not finish within 120 s');
      await page.waitForTimeout(300);
    }
    // The iso preset leaves wide margins. The narrow layout has no room to spare.
    const viewport = page.viewportSize();
    if (viewport && viewport.width > viewport.height) {
      await page.mouse.move(viewport.width * 0.62, viewport.height * 0.55);
      for (let i = 0; i < 3; i++) {
        await page.mouse.wheel(0, -240);
        await page.waitForTimeout(120);
      }
    }
    await page.waitForTimeout(1500);
    writeFileSync(outFile, await page.screenshot({ type: 'png' }));
    console.log(`wrote ${outFile}`);
  } finally {
    await page.close();
  }
}

async function captureManifestScreenshots(browser: Browser): Promise<void> {
  const out = (name: string): string => resolve(MANIFEST_OUT, name);
  await capturePlanner(browser, KITCHEN_DRAWER, out('layout-wide.png'), MANIFEST_WIDE);
  await captureDesigner(browser, out('designer-wide.png'), MANIFEST_WIDE);
  await captureBaseplate(browser, out('baseplate-wide.png'), MANIFEST_WIDE);
  await capturePlanner(browser, DESK_DRAWER, out('layout-narrow.png'), MANIFEST_NARROW);
  await captureDesigner(browser, out('designer-narrow.png'), MANIFEST_NARROW);
}

// ---------------------------------------------------------------------------
// OG cards
// ---------------------------------------------------------------------------

interface OgCard {
  slug: string;
  title: string;
  subtitle: string;
  style: 'dark' | 'light';
  /** Landing screenshot used as the inset, relative to LANDING_OUT */
  inset: string;
  /** CSS background-position for the inset; UI shots read best anchored left,
   * centered renders need `center`. */
  insetPosition?: string;
}

const OG_CARDS: OgCard[] = [
  {
    slug: 'home',
    title: 'Plan & Print Gridfinity Drawer Organizers',
    subtitle: 'Drag-and-drop planner · custom bin generator · STL, STEP & 3MF export',
    style: 'dark',
    inset: 'tool-drawer-layout.png',
  },
  {
    slug: 'designer',
    title: 'Gridfinity Bin Designer',
    subtitle: 'Custom bins with compartments, cutouts & label tabs — free, in your browser',
    style: 'dark',
    inset: 'multicolor-organizer-bin-app.png',
    insetPosition: 'center',
  },
  {
    slug: 'baseplate',
    title: 'Gridfinity Baseplate Maker',
    subtitle: 'Any drawer size · magnet holes · automatic print-bed splitting',
    style: 'dark',
    inset: 'baseplate-preview.png',
  },
  {
    slug: 'community',
    title: 'Community Gridfinity Designs',
    subtitle: 'Designs shared by other makers — free to remix and print',
    style: 'dark',
    inset: 'multicolor-organizer-bin-app.png',
    insetPosition: 'center',
  },
  {
    slug: 'gridfinity-generator',
    title: 'Gridfinity Generator',
    subtitle: 'Bins and baseplates, generated in your browser — STL, STEP & 3MF',
    style: 'dark',
    inset: 'multicolor-organizer-bin-app.png',
    insetPosition: 'center',
  },
  {
    slug: 'gridfinity-bin-generator',
    title: 'Gridfinity Bin Generator',
    subtitle: 'Parametric bins with a real-time 3D preview — free, no account',
    style: 'dark',
    inset: 'honeycomb-caddy-bin-app.png',
    insetPosition: 'center',
  },
  {
    slug: 'gridfinity-baseplate-generator',
    title: 'Gridfinity Baseplate Generator',
    subtitle: 'Magnet holes, edge padding & print-bed splitting',
    style: 'dark',
    inset: 'baseplate-preview.png',
  },
  {
    slug: 'guide',
    title: 'Gridfinity Drawer Planning Guide',
    subtitle: 'Measure, plan, and print a drawer organizer that fits the first time',
    style: 'light',
    inset: 'tool-drawer-layout.png',
  },
  {
    slug: 'what-is-gridfinity',
    title: 'What is Gridfinity?',
    subtitle: 'The 42mm modular storage system for 3D printing, explained',
    style: 'light',
    inset: 'multicolor-organizer-bin-app.png',
    insetPosition: 'center',
  },
  {
    slug: 'gridfinity-sizes',
    title: 'Gridfinity Sizes Reference',
    subtitle: 'Bin and baseplate dimensions on the 42mm grid',
    style: 'light',
    inset: 'honeycomb-caddy-bin-app.png',
    insetPosition: 'center',
  },
  {
    slug: 'gridfinity-tool-drawer',
    title: 'Gridfinity Tool Drawer Organizer',
    subtitle: 'Plan the layout, print fitted bins for every tool',
    style: 'light',
    inset: 'tool-drawer-layout.png',
  },
  {
    slug: '3d-printed-drawer-organizer',
    title: '3D Printed Drawer Organizer',
    subtitle: 'Plan the bins for your own drawer, then print them',
    style: 'light',
    inset: 'kitchen-drawer-layout.png',
  },
  {
    slug: 'gridfinity-kitchen-drawer',
    title: 'Gridfinity Kitchen Drawer Organizer',
    subtitle: 'Utensils, cutlery, and the junk drawer — organized for good',
    style: 'light',
    inset: 'kitchen-drawer-layout.png',
  },
  {
    slug: 'gridfinity-cutout-generator',
    title: 'Gridfinity Cutout Generator',
    subtitle: 'Shaped cavities for any tool, drawn or imprinted from an STL',
    style: 'light',
    inset: 'tool-drawer-layout.png',
  },
  {
    slug: 'gridfinity-calculator',
    title: 'Gridfinity Calculator',
    subtitle: 'Drawer millimeters → grid units, leftover space & max bin height',
    style: 'light',
    inset: 'tool-drawer-layout.png',
  },
  {
    slug: 'gridfinity-drawers',
    title: 'Gridfinity Drawer Sizes',
    subtitle: 'Find Gridfinity layouts for common drawers, or measure your own',
    style: 'light',
    inset: 'drawer-ikea-alex-baseplate.png',
  },
  {
    slug: 'gridfinity-ikea-alex',
    title: 'Gridfinity for IKEA Alex Drawers',
    subtitle: 'Measure your Alex drawer, open a sized layout, and generate a split baseplate',
    style: 'light',
    inset: 'drawer-ikea-alex-baseplate.png',
  },
  {
    slug: 'gridfinity-milwaukee-packout',
    title: 'Gridfinity for Milwaukee Packout Drawers',
    subtitle: 'Size a Packout drawer layout, choose bin heights, and generate a split baseplate',
    style: 'light',
    inset: 'drawer-milwaukee-packout-baseplate.png',
  },
  {
    slug: 'gridfinity-ikea-kallax',
    title: 'Gridfinity for IKEA Kallax Drawers',
    subtitle: 'Measure your Kallax insert drawer, open a sized planner, and make a split baseplate',
    style: 'light',
    inset: 'drawer-ikea-kallax-baseplate.png',
  },
  {
    slug: 'gridfinity-ikea-malm',
    title: 'Gridfinity for IKEA Malm Drawers',
    subtitle: 'Size a Gridfinity planner, bins, and a split baseplate for your Malm chest',
    style: 'light',
    inset: 'drawer-ikea-malm-baseplate.png',
  },
  {
    slug: 'gridfinity-ikea-helmer',
    title: 'Gridfinity for IKEA Helmer Drawers',
    subtitle: 'Measure your Helmer drawer, choose the matching layout, and size a baseplate',
    style: 'light',
    inset: 'drawer-ikea-helmer-baseplate.png',
  },
  {
    slug: 'gridfinity-software',
    title: 'Gridfinity Software Compared',
    subtitle: 'Online generators vs OpenSCAD vs CAD plugins — what to use when',
    style: 'light',
    inset: 'bit-organizer-bin-app.png',
    insetPosition: 'center',
  },
];

function ogCardHtml(card: OgCard, insetDataUrl: string): string {
  const dark = card.style === 'dark';
  const bg = dark ? '#0f0f12' : '#f5f4f1';
  const fg = dark ? '#fafafa' : '#1a1a1f';
  const muted = dark ? '#a1a1aa' : '#52525b';
  const border = dark ? '#2a2a35' : '#d4d4d8';
  const surface = dark ? '#1a1a1f' : '#ffffff';
  return `<!doctype html>
<html><head>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;600;700&display=block" rel="stylesheet">
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body {
    width: 1200px; height: 630px; overflow: hidden;
    background: ${bg}; color: ${fg};
    font-family: 'IBM Plex Sans', system-ui, sans-serif;
    display: flex; align-items: center; gap: 48px;
    padding: 56px 0 56px 64px;
  }
  .text { width: 460px; flex-shrink: 0; display: flex; flex-direction: column; height: 100%; }
  .logo { display: flex; align-items: center; gap: 12px; font-weight: 600; font-size: 20px; }
  .logo svg { width: 32px; height: 32px; color: #3b82f6; }
  h1 { font-size: 46px; line-height: 1.15; font-weight: 700; letter-spacing: -0.02em; margin-top: 40px; }
  .subtitle { font-size: 22px; line-height: 1.45; color: ${muted}; margin-top: 20px; }
  .domain { margin-top: auto; font-size: 18px; font-weight: 600; color: #f59e0b; }
  .shot {
    flex: 1; height: 100%;
    border: 1px solid ${border}; border-right: none;
    border-radius: 16px 0 0 16px;
    background: ${surface} url(${insetDataUrl}) ${card.insetPosition ?? 'left center'} / cover no-repeat;
    box-shadow: 0 24px 64px rgba(0,0,0,${dark ? '0.5' : '0.15'});
  }
</style>
</head><body>
  <div class="text">
    <div class="logo">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/>
        <rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>
      </svg>
      <span>Gridfinity Layout Tool</span>
    </div>
    <h1>${card.title}</h1>
    <div class="subtitle">${card.subtitle}</div>
    <div class="domain">GridfinityLayoutTool.com</div>
  </div>
  <div class="shot"></div>
</body></html>`;
}

async function renderOgCards(browser: Browser): Promise<void> {
  const slugs = process.env.OG_SLUGS?.split(',').map((s) => s.trim());
  const page = await browser.newPage({ viewport: OG_VIEWPORT, deviceScaleFactor: 1 });
  try {
    for (const card of OG_CARDS.filter((c) => !slugs || slugs.includes(c.slug))) {
      const insetPath = resolve(LANDING_OUT, card.inset);
      const insetDataUrl = `data:image/png;base64,${readFileSync(insetPath).toString('base64')}`;
      await page.setContent(ogCardHtml(card, insetDataUrl), { waitUntil: 'networkidle' });
      await page.evaluate(() => document.fonts.ready);
      const outFile = resolve(OG_OUT, `${card.slug}.png`);
      writeFileSync(outFile, await page.screenshot({ type: 'png' }));
      console.log(`wrote ${outFile}`);
    }
  } finally {
    await page.close();
  }
}

// ---------------------------------------------------------------------------
// Your 2026 card
// ---------------------------------------------------------------------------

/** Sample cards on the image, by position in the story: biggest drawer, most complicated, type. */
const YOUR_2026_CARDS = [4, 10, 12];
const MOST_COMPLICATED_CARD = 10;

/**
 * The /your-2026 share card: three cards of the sample year (`?demo`), fanned
 * on the opening card's cobalt. Seasonal, so it stays out of OG_CARDS and their
 * shared template.
 */
async function renderYour2026Og(browser: Browser): Promise<void> {
  const context = await browser.newContext({
    viewport: { width: 360, height: 640 },
    deviceScaleFactor: 2,
    reducedMotion: 'reduce',
  });
  const shots: string[] = [];
  try {
    const page = await context.newPage();
    await page.goto(`${BASE}/your-2026?demo`);
    await page.waitForSelector('section[aria-roledescription="slide"]', {
      timeout: 120000,
    });
    // Paused, so no card moves on by itself between the key presses.
    await page.keyboard.press(' ');
    // The control row (save, sound, play, close) is player chrome, and a paused
    // player shows its play icon, which reads as a stalled story in a share card.
    await page.evaluate(() => {
      const row = document.querySelector('button[aria-label="Close"]')?.parentElement;
      if (row) row.style.visibility = 'hidden';
    });
    let at = 0;
    for (const index of YOUR_2026_CARDS) {
      for (; at < index; at++) await page.keyboard.press('ArrowRight');
      if (index === MOST_COMPLICATED_CARD) {
        // The turning bin's own canvas; every card also draws on a 2D one.
        await page.waitForSelector('[data-year-model] [role="img"] canvas', { timeout: 60000 });
      }
      await page.waitForTimeout(1500);
      const png = await page.screenshot({ type: 'png' });
      shots.push(`data:image/png;base64,${png.toString('base64')}`);
    }
  } finally {
    await context.close();
  }

  const [left, middle, right] = shots;
  const html = `<!doctype html>
<html><head>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Anybody:wdth,wght@50..150,900&family=Fredoka:wght@500;600&display=block" rel="stylesheet">
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body {
    width: 1200px; height: 630px; overflow: hidden; position: relative;
    background: #2733E0; color: #FFFFFF; font-family: 'Fredoka', system-ui, sans-serif;
  }
  .text { position: absolute; left: 64px; top: 56px; bottom: 56px; width: 470px; display: flex; flex-direction: column; }
  .kicker { font-family: 'Anybody', sans-serif; font-weight: 900; font-stretch: 62%; font-size: 150px; line-height: 0.86; letter-spacing: -0.01em; margin-top: 40px; }
  .subtitle { font-size: 26px; font-weight: 600; line-height: 1.35; margin-top: 34px; }
  .domain { margin-top: auto; font-size: 20px; font-weight: 500; color: #D4FF38; }
  .card { position: absolute; width: 210px; height: 373px; border-radius: 18px; overflow: hidden;
    box-shadow: 0 24px 0 rgba(14,23,115,0.55), 0 30px 60px rgba(14,23,115,0.45);
    background-size: cover; background-position: center; }
  .left { left: 580px; top: 150px; transform: rotate(-7deg); }
  .right { left: 980px; top: 150px; transform: rotate(7deg); }
  .middle { left: 760px; top: 96px; width: 240px; height: 427px; z-index: 1; }
</style>
</head><body>
  <div class="text">
    <div class="kicker">Your<br>2026</div>
    <div class="subtitle">Your year in bins: drawers, prints, the most complicated thing you made, and the people who kept it free.</div>
    <div class="domain">GridfinityLayoutTool.com</div>
  </div>
  <div class="card left" style="background-image:url(${left})"></div>
  <div class="card right" style="background-image:url(${right})"></div>
  <div class="card middle" style="background-image:url(${middle})"></div>
</body></html>`;

  const page = await browser.newPage({
    viewport: OG_VIEWPORT,
    deviceScaleFactor: 1,
  });
  try {
    await page.setContent(html, { waitUntil: 'networkidle' });
    await page.evaluate(() => document.fonts.ready);
    // JPEG: the 3D render makes a PNG over three times larger.
    const outFile = resolve(OG_OUT, 'your-2026.jpg');
    writeFileSync(outFile, await page.screenshot({ type: 'jpeg', quality: 90 }));
    console.log(`wrote ${outFile}`);
  } finally {
    await page.close();
  }
}
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  mkdirSync(LANDING_OUT, { recursive: true });
  mkdirSync(OG_OUT, { recursive: true });
  mkdirSync(SERP_OUT, { recursive: true });
  mkdirSync(MANIFEST_OUT, { recursive: true });
  const browser = await chromium.launch();
  try {
    const only = process.env.ONLY?.split(',').map((s) => s.trim());
    const want = (step: string): boolean => !only || only.includes(step);

    if (want('planner')) {
      await capturePlanner(browser, TOOL_DRAWER, resolve(LANDING_OUT, 'tool-drawer-layout.png'));
      await capturePlanner(
        browser,
        KITCHEN_DRAWER,
        resolve(LANDING_OUT, 'kitchen-drawer-layout.png')
      );
    }
    if (want('renders')) {
      await captureDesignerRender(browser, {
        outFile: resolve(LANDING_OUT, 'multicolor-organizer-bin.png'),
        query: 'example=hero-multicolor-organizer',
        theme: 'light',
        zoomSteps: 5,
      });
      await captureDesignerRender(browser, {
        outFile: resolve(LANDING_OUT, 'honeycomb-caddy-bin.png'),
        query: 'example=hero-honeycomb-caddy',
        theme: 'light',
        zoomSteps: 5,
      });
      await captureDesignerRender(browser, {
        outFile: resolve(LANDING_OUT, 'bit-organizer-bin.png'),
        query: `params=${encodeURIComponent(Buffer.from(JSON.stringify(BIT_ORGANIZER_PARAMS)).toString('base64'))}`,
        theme: 'light',
        zoomSteps: 5,
      });
      // The `-app` variants are the OG card insets: the same bins as the
      // designer shows them, dark theme and plain preview color, so a shared
      // link looks like the app rather than the gallery palette. The light
      // renders above stay for the content pages, which are light.
      await captureDesignerRender(browser, {
        outFile: resolve(LANDING_OUT, 'multicolor-organizer-bin-app.png'),
        query: 'example=hero-multicolor-organizer&colors=0',
        theme: 'dark',
        zoomSteps: 5,
      });
      await captureDesignerRender(browser, {
        outFile: resolve(LANDING_OUT, 'honeycomb-caddy-bin-app.png'),
        query: 'example=hero-honeycomb-caddy&colors=0',
        theme: 'dark',
        zoomSteps: 5,
      });
      await captureDesignerRender(browser, {
        outFile: resolve(LANDING_OUT, 'bit-organizer-bin-app.png'),
        query: `params=${encodeURIComponent(Buffer.from(JSON.stringify(BIT_ORGANIZER_PARAMS)).toString('base64'))}`,
        theme: 'dark',
        zoomSteps: 5,
      });
    }
    if (want('serp')) {
      await captureSerpThumbnail(browser, {
        outFile: resolve(SERP_OUT, 'gridfinity-generator.png'),
        query: `example=hero-multicolor-organizer&body=${encodeURIComponent('#2ea3a3')}`,
        // Teal body against the example's amber lip and coral scoop. The
        // gallery's neutral body sits at nearly the same value as the light
        // backdrop, so the silhouette dissolves at thumbnail scale.
        zoomSteps: 9,
      });
      // A distinct subject per page: repeating one render across the SERP
      // teaches Google nothing about which page it belongs to.
      await captureSerpThumbnail(browser, {
        outFile: resolve(SERP_OUT, 'gridfinity-sizes.png'),
        query: `example=hero-honeycomb-caddy&body=${encodeURIComponent('#e0552e')}`,
        zoomSteps: 9,
      });
      await captureSerpThumbnail(browser, {
        outFile: resolve(SERP_OUT, 'what-is-gridfinity.png'),
        query: `example=hero-handled-tote&body=${encodeURIComponent('#2e6fd4')}`,
        zoomSteps: 9,
      });
    }
    if (want('baseplate')) {
      await captureBaseplate(browser, resolve(LANDING_OUT, 'baseplate-preview.png'));
    }
    if (want('localized')) {
      for (const shots of LOCALIZED_SHOTS) await captureLocalizedShots(browser, shots);
    }
    if (want('drawers')) {
      for (const render of DRAWER_RENDERS) await captureDrawerBaseplate(browser, render);
    }
    if (want('manifest')) {
      await captureManifestScreenshots(browser);
    }
    if (want('og')) {
      await renderOgCards(browser);
    }
    if (want('your2026')) {
      await renderYour2026Og(browser);
    }
    if (['planner', 'renders', 'baseplate', 'localized', 'drawers'].some(want)) {
      console.log('Content pages serve WebP copies of these images: run `pnpm run gen:webp` next.');
    }
  } finally {
    await browser.close();
  }
}

main().catch((e: unknown) => {
  console.error(e);
  process.exit(1);
});
