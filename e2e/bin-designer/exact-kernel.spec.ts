/**
 * Loads the exact kernel in the browser and exports one bin with it. CI runs this
 * in WebKit for each new kernel, because Safari can refuse a kernel that Chromium
 * loads. Neither test needs WebGL.
 */

import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { isOk } from '@/core/result';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { parseSTLBinary } from '@/shared/generation/stlParser';
import { designLinkUrl } from '@/shared/plan/designLink';
import type { DesignExportFormat } from '@/shared/plan/designLink';
import type { BinParams, Cutout } from '@/shared/types/bin';
import { expect, test } from '../fixtures';

const BIN_TOP_MM = 21;
const POCKET_DEPTH_MM = 5;
// No other round face of this bin has this radius.
const SCOOP_RADIUS_MM = 2.3;

const pocket = (id: string, x: number): Cutout => ({
  id,
  shape: 'rectangle',
  x,
  y: 5,
  width: 12,
  depth: 26,
  cutDepth: POCKET_DEPTH_MM,
  rotation: 0,
  cornerRadius: 0,
  label: '',
  groupId: 'group',
  scoopRadiusW: SCOOP_RADIUS_MM,
  scoopRadiusD: SCOOP_RADIUS_MM,
});

const GROUPED_SCOOP: BinParams = {
  ...DEFAULT_BIN_PARAMS,
  width: 1,
  depth: 1,
  height: 3,
  style: 'solid',
  base: { ...DEFAULT_BIN_PARAMS.base, solid: true, stackingLip: false },
  cutouts: [pocket('left', 5), pocket('right', 21)],
};

async function exportBin(page: Page, origin: string, format: DesignExportFormat): Promise<Buffer> {
  const link = designLinkUrl(origin, { name: 'Grouped scoop', params: GROUPED_SCOOP }, format);
  if (!isOk(link)) throw new Error('The design does not fit in a link');
  await page.goto(link.value);

  // The button has this name only when the kernel is ready.
  const button = page
    .getByRole('dialog')
    .getByRole('button', { name: `Download ${format.toUpperCase()}` });
  await expect(button).toBeEnabled({ timeout: 90_000 });
  const download = page.waitForEvent('download', { timeout: 90_000 });
  await button.click();
  return readFileSync(await (await download).path());
}

test.describe('Exact kernel', () => {
  const log: string[] = [];

  test.beforeEach(({ page }) => {
    test.setTimeout(240_000);
    log.length = 0;
    page.on('console', (message) => log.push(`${message.type()}: ${message.text()}`));
    page.on('pageerror', (error) => log.push(`pageerror: ${error.message}`));
  });

  // The reason why a kernel did not load is only in the browser's console.
  test.afterEach(({ browserName }, info) => {
    if (info.status === info.expectedStatus) return;
    process.stdout.write(`${browserName} console:\n${log.join('\n')}\n`);
  });

  test('writes a grouped scoop to a STEP file', async ({ page, baseURL }) => {
    const step = (await exportBin(page, baseURL ?? '', 'step')).toString('utf8');

    // The draft kernel has triangles only, so it cannot write a STEP file.
    expect(step).toContain('Open CASCADE');
    expect(step).toMatch(new RegExp(`CYLINDRICAL_SURFACE\\('',#\\d+,${SCOOP_RADIUS_MM}\\)`));
  });

  test('makes a mesh of a grouped scoop', async ({ page, baseURL }) => {
    const stl = parseSTLBinary(new Uint8Array(await exportBin(page, baseURL ?? '', 'stl')).buffer);
    if (!isOk(stl)) throw new Error('The STL file is not valid');
    const { vertices } = stl.value;

    expect(vertices.every(Number.isFinite)).toBe(true);
    const heights = vertices.filter((_, index) => index % 3 === 2);
    expect(Math.max(...heights)).toBeCloseTo(BIN_TOP_MM, 3);
    // A pocket with square edges has no point between its floor and its rim.
    const floor = BIN_TOP_MM - POCKET_DEPTH_MM;
    const inScoop = heights.filter((z) => z > floor + 0.05 && z < floor + SCOOP_RADIUS_MM - 0.05);
    expect(inScoop.length).toBeGreaterThan(0);
  });
});
