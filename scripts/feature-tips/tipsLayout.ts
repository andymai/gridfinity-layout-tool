import type { Page } from '@playwright/test';
import type { LayoutTipId } from '../../src/shared/layoutTips';
import { WORKBENCH } from '../docs-capture/fixtures';
import type { FixtureLayout } from '../docs-capture/fixtures';
import { label } from '../docs-capture/labels';
import { frameAround, openDocsSession, union } from '../docs-capture/session';
import type { DocsSession, Rect, Shot } from '../docs-capture/session';
import { cellCenter, gridArea, openLayouts } from '../docs-capture/shots/layoutEditor';
import { FRAME_PX } from './encode';
import type { Theme, ThemeFrames } from './stage';
import { easeInOut } from './tips3d';
import type { Clip } from './tips3d';

export interface LayoutTip {
  id: LayoutTipId;
  capture(base: string): Promise<Clip>;
}

const FADE = 12;
const VIEW: Rect = { x: 0, y: 0, width: 1440, height: 900 };

async function blend(page: Page, a: Buffer, b: Buffer, t: number): Promise<Buffer> {
  const url = await page.evaluate(
    async ([x, y, k]) => {
      const load = (src: string): Promise<HTMLImageElement> =>
        new Promise((resolve, reject) => {
          const img = new Image();
          img.onload = () => resolve(img);
          img.onerror = reject;
          img.src = src;
        });
      const [ia, ib] = await Promise.all([load(x), load(y)]);
      const c = document.createElement('canvas');
      c.width = ia.naturalWidth;
      c.height = ia.naturalHeight;
      const g = c.getContext('2d');
      if (!g) throw new Error('no 2d context');
      g.drawImage(ia, 0, 0);
      g.globalAlpha = k;
      g.drawImage(ib, 0, 0, c.width, c.height);
      return c.toDataURL('image/png');
    },
    [
      `data:image/png;base64,${a.toString('base64')}`,
      `data:image/png;base64,${b.toString('base64')}`,
      t,
    ] as const
  );
  return Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
}

type Act = (s: DocsSession, record: (crop: Rect) => Promise<void>) => Promise<number>;

/** Records `act` in one theme, then fades the last frame into the first so the clip loops. */
async function take(
  base: string,
  theme: Theme,
  id: LayoutTipId,
  fixture: FixtureLayout,
  act: Act
): Promise<{ frames: Buffer[]; poster: number }> {
  const shot: Shot = { id: `tip-${id}`, kind: 'clip', async take() {} };
  const s = await openDocsSession(base, theme, shot);
  try {
    await openLayouts(s, fixture);
    const poster = await act(s, (crop) => s.ui.record(crop, FRAME_PX.width / crop.width));
    const frames = s.ui.stop();
    const first = frames.at(0);
    const last = frames.at(-1);
    if (!first || !last) throw new Error(`${id} recorded nothing`);
    for (let k = 1; k < FADE; k++) {
      frames.push(await blend(s.page, last, first, easeInOut(k / FADE)));
    }
    return { frames, poster };
  } finally {
    await s.close();
  }
}

function layoutTip(id: LayoutTipId, fixture: FixtureLayout, act: Act): LayoutTip {
  return {
    id,
    async capture(base) {
      const dark = await take(base, 'dark', id, fixture, act);
      const light = await take(base, 'light', id, fixture, act);
      if (dark.frames.length !== light.frames.length) {
        throw new Error(`${id}: takes differ, ${dark.frames.length} vs ${light.frames.length}`);
      }
      return {
        frames: dark.frames.map((d, i): ThemeFrames => ({ dark: d, light: light.frames[i] ?? d })),
        poster: dark.poster,
      };
    },
  };
}

const W = WORKBENCH.width;
const D = WORKBENCH.depth;
const benchBins = WORKBENCH.bins ?? [];

/** The workbench with a short bin on a second layer, over the hex keys. */
const STACKED: FixtureLayout = {
  ...WORKBENCH,
  layers: [
    { name: 'Layer 1', height: 6 },
    { name: 'Layer 2', height: 3 },
  ],
  bins: [
    ...benchBins,
    { x: 0, y: 0, w: 2, d: 2, h: 3, label: 'Pencils', cat: 'Hand tools', layer: 1 },
  ],
};

/** The workbench with its two electrical bins under one label, so one list row holds both. */
const WIRING: FixtureLayout = {
  ...WORKBENCH,
  bins: benchBins.map((b) => (b.cat === 'Electrical' ? { ...b, label: 'Wiring' } : b)),
};

const header = (s: DocsSession, key: 'grid.selectColumnAria' | 'grid.selectRowAria', n: number) =>
  s.box(
    s.page.getByRole('button', {
      name: label(key, key === 'grid.selectColumnAria' ? { column: n } : { row: n }),
      exact: true,
    })
  );

const layers = layoutTip('layers', STACKED, async (s, record) => {
  const heading = await s.box(s.page.getByRole('button', { name: label('common.layers') }).first());
  const front = await header(s, 'grid.selectRowAria', 1);
  const col = await header(s, 'grid.selectColumnAria', 4);
  const area: Rect = {
    x: 0,
    y: heading.y - 12,
    width: col.x + col.width,
    height: front.y + front.height - heading.y + 12,
  };
  const crop = frameAround(area, 0, 4 / 3, VIEW);
  const upper = s.page.getByText('Layer 2', { exact: true }).first();
  const stats = await s.box(
    s.page
      .getByText(new RegExp(label('layers.layerFilled', { name: 'Layer \\d+', coverage: '\\d+' })))
      .first()
  );
  await s.ui.park(stats.x + stats.width * 0.6, stats.y + stats.height / 2);
  await record(crop);
  await s.ui.hold(0.8);
  await s.ui.click(upper);
  await s.ui.hold(1.2);
  const from = await cellCenter(s, 3, 3);
  const to = await cellCenter(s, 4, 2);
  await s.ui.drag(from, to, 18);
  await s.ui.hold(0.4);
  const poster = s.ui.recorded();
  await s.ui.moveTo(to[0] + 70, to[1] + 40);
  await s.ui.hold(1.2);
  return poster;
});

const categories = layoutTip('categories', WORKBENCH, async (s, record) => {
  const row = (name: string) => s.page.getByText(name, { exact: true }).first();
  const names = ['Fasteners', 'Bits', 'Hand tools'];
  const list = union(...(await Promise.all(names.map((n) => s.box(row(n))))));
  const heading = await s.box(
    s.page.getByRole('button', { name: label('common.categories') }).first()
  );
  const grid = await gridArea(s, W, D);
  const col = await header(s, 'grid.selectColumnAria', 6);
  const top = await header(s, 'grid.selectRowAria', 5);
  const area = union(list, heading, {
    x: grid.x,
    y: top.y,
    width: col.x + col.width - grid.x,
    height: grid.y + grid.height - top.y,
  });
  const crop = frameAround({ ...area, x: 0, width: area.x + area.width }, 8, 4 / 3, VIEW);
  const rest: [number, number] = [list.x + list.width * 0.6, list.y + list.height + 60];
  await s.ui.park(...rest);
  await record(crop);
  await s.ui.hold(0.6);
  let poster = 0;
  for (const name of names) {
    const b = await s.box(row(name));
    await s.ui.moveTo(b.x + b.width / 2, b.y + b.height / 2);
    if (name === 'Bits') poster = s.ui.recorded() + 12;
    await s.ui.hold(1);
  }
  await s.ui.moveTo(...rest);
  await s.ui.hold(0.6);
  return poster;
});

const binList = layoutTip('binList', WIRING, async (s, record) => {
  const rowOf = (name: string) =>
    s.page.locator('[data-print-list]').getByText(name, { exact: true }).first();
  // The inspector grows when a bin is selected and would push the list out of the frame.
  await s.ui.preClick(s.page.getByRole('button', { name: label('rightPanel.selection') }).first());
  await s.ui.warm(10);
  const grid = await gridArea(s, W, D);
  const col = await header(s, 'grid.selectColumnAria', 6);
  const area: Rect = {
    x: col.x - 8,
    y: grid.y,
    width: VIEW.width - col.x + 8,
    height: grid.height,
  };
  const crop = frameAround(area, 0, 4 / 3, VIEW);
  const wiring = await s.box(rowOf('Wiring'));
  const rest: [number, number] = [wiring.x + 140, wiring.y + wiring.height + 70];
  await s.ui.park(...rest);
  await record(crop);
  await s.ui.hold(0.6);
  await s.ui.click(rowOf('Screwdrivers'));
  await s.ui.hold(1.2);
  await s.ui.click(rowOf('Wiring'));
  const poster = s.ui.recorded() + 12;
  await s.ui.hold(1.4);
  await s.ui.moveTo(...rest);
  await s.page.keyboard.press('Escape');
  await s.ui.hold(0.8);
  return poster;
});

export const TIPS_LAYOUT: readonly LayoutTip[] = [layers, categories, binList];
