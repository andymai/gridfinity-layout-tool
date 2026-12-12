/**
 * Captures the feature-tip clips of the bin designer, the baseplate generator
 * and the layout editor, one H.264 loop and one poster per theme.
 *
 * Usage: run the dev server, then `pnpm run capture:feature-tips [id,...]`.
 * A baseplate tip is named `baseplate:<id>` and a layout editor tip
 * `layout:<id>`. BASE_URL picks the dev server (default http://localhost:5173).
 * Each tip's frames are kept under node_modules/.cache/feature-tips/<id>/
 * (baseplate/<id>/, layout/<id>/) for review.
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { encodeClip } from './encode';
import { openBaseplateStage, openStage } from './stage';
import type { Theme } from './stage';
import { TIPS_3D } from './tips3d';
import type { Clip } from './tips3d';
import { TIPS_BASEPLATE } from './tipsBaseplate';
import { TIPS_LAYOUT } from './tipsLayout';
import { TIPS_UI } from './tipsUi';

const ROOT = process.cwd();
const WORK = resolve(ROOT, 'node_modules/.cache/feature-tips');
const BASE = process.env.BASE_URL ?? 'http://localhost:5173';
/** CSS px at 2x: the 4:3 frame every clip is rendered in before the downscale. */
const FRAME = { width: 640, height: 480 };

interface Surface {
  prefix: string;
  out: string;
  /** Under WORK, where the frames are kept. */
  work: string;
  ids: readonly string[];
  /** Opens one stage and captures each named tip on it, in order. */
  capture(ids: readonly string[], each: (id: string, clip: Clip) => void): Promise<void>;
}

const DESIGNER_TIPS = [...TIPS_3D, ...TIPS_UI];

const SURFACES: readonly Surface[] = [
  {
    prefix: '',
    out: 'src/features/bin-designer/data/featureTips/clips',
    work: '.',
    ids: DESIGNER_TIPS.map((t) => t.id),
    async capture(ids, each) {
      const stage = await openStage(BASE, FRAME, cardSurfaces());
      try {
        for (const tip of DESIGNER_TIPS.filter((t) => ids.includes(t.id))) {
          each(tip.id, await tip.capture({ stage, base: BASE }));
        }
      } finally {
        await stage.close();
      }
    },
  },
  {
    prefix: 'baseplate:',
    out: 'src/features/baseplate/data/featureTips/clips',
    work: 'baseplate',
    ids: TIPS_BASEPLATE.map((t) => t.id),
    async capture(ids, each) {
      const stage = await openBaseplateStage(BASE, FRAME, cardSurfaces());
      try {
        for (const tip of TIPS_BASEPLATE.filter((t) => ids.includes(t.id))) {
          each(tip.id, await tip.capture(stage));
        }
      } finally {
        await stage.close();
      }
    },
  },
  {
    prefix: 'layout:',
    out: 'src/shared/layoutTips/clips',
    work: 'layout',
    ids: TIPS_LAYOUT.map((t) => t.id),
    async capture(ids, each) {
      for (const tip of TIPS_LAYOUT.filter((t) => ids.includes(t.id))) {
        each(tip.id, await tip.capture(BASE));
      }
    },
  },
];

function cardSurfaces(): Record<Theme, string> {
  const token = (file: string): string => {
    const match = /--bg-elevated:\s*(#[0-9a-fA-F]{6})/.exec(
      readFileSync(resolve(ROOT, file), 'utf8')
    );
    if (!match?.[1]) throw new Error(`no --bg-elevated in ${file}`);
    return match[1];
  };
  return { dark: token('src/index.css'), light: token('src/shell/styles/themes.css') };
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.length > 1 || args.some((a) => a.startsWith('-'))) {
    throw new Error('usage: capture:feature-tips [id,id,...]');
  }
  const named = args.at(0)?.split(',');
  const known = SURFACES.flatMap((s) => s.ids.map((id) => s.prefix + id));
  const unknown = named?.filter((n) => !known.includes(n)) ?? [];
  if (unknown.length > 0) throw new Error(`unknown tip: ${unknown.join(',')}`);

  for (const surface of SURFACES) {
    const ids = surface.ids.filter((id) => !named || named.includes(surface.prefix + id));
    if (ids.length === 0) continue;
    let started = Date.now();
    await surface.capture(ids, (id, { frames, poster }) => {
      encodeClip(id, frames, poster, resolve(WORK, surface.work), resolve(ROOT, surface.out));
      const seconds = ((Date.now() - started) / 1000).toFixed(0);
      console.log(`${surface.prefix}${id}: ${frames.length} frames in ${seconds} s`);
      started = Date.now();
    });
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
