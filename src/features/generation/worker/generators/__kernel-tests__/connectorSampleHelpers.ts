/**
 * Shared helpers for the connector fit-sample tray tests.
 *
 * The label seam cases have one test file per connector style because Vitest
 * runs files in parallel but the cases of one file in sequence. In one file they
 * set the time of the whole CI run. Do not merge them.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import {
  box,
  getBounds,
  intersect,
  measureVolume,
  translate,
  unwrap,
  type Shape3D,
  type ValidSolid,
} from 'brepjs';
import type { ResolvedBaseplateParams } from '@/shared/types/bin';
import { isOk } from '@/core/result';
import { loadTestFonts } from '@/test/loadTestFonts';
import { buildConnectorSampleTray, LABEL_DEPTH } from '../connectorSample';
import { initBrepjs } from './wasmInit';

export const TEST_TIMEOUT_MS = 120_000;

/** Five fit offsets, each a front and back coupon. */
export const COUPONS_PER_TRAY = 10;

/** Call once at the top level of a test file. */
export function setupConnectorSampleKernel(): void {
  beforeAll(async () => {
    await initBrepjs();
    // Without jetbrains-mono registered, buildTextSolid returns null and coupons
    // ship textless but still watertight — so the label assertion below would pass
    // on unlabeled output. Register it the way the worker does at init.
    await loadTestFonts(['jetbrains-mono']);
  }, 60000);
}

export const defaults = (
  overrides: Partial<ResolvedBaseplateParams> = {}
): ResolvedBaseplateParams => ({
  width: 2,
  depth: 2,
  gridUnitMm: 42,
  magnetHoles: false,
  magnetDiameter: 6.5,
  magnetDepth: 2.4,
  paddingLeft: 0,
  paddingRight: 0,
  paddingFront: 0,
  paddingBack: 0,
  fractionalEdgeX: 'end',
  fractionalEdgeY: 'end',
  ...overrides,
});

export const vol = (s: Parameters<typeof measureVolume>[0]): number => {
  const r = measureVolume(s);
  if (!isOk(r)) throw new Error('measureVolume failed');
  return r.value;
};

/**
 * Volume of raised label that has no coupon material under it (mm³): the label
 * layer, lowered 0.3mm, must still lie inside the coupon. Text over a groove or
 * a pocket opening at the seam would block the mating part.
 */
function unsupportedLabelMm3(piece: Shape3D): number {
  const b = getBounds(piece);
  const slab = box(b.xMax - b.xMin + 2, b.yMax - b.yMin + 2, LABEL_DEPTH, {
    at: [(b.xMin + b.xMax) / 2, (b.yMin + b.yMax) / 2, 0.02 + LABEL_DEPTH / 2],
  });
  const layer = unwrap(intersect(piece as ValidSolid, slab));
  const lowered = translate(layer, [0, 0, -0.3]);
  const kept = intersect(piece as ValidSolid, lowered);
  const missing = vol(layer) - (kept.ok ? vol(kept.value) : 0);
  for (const s of [slab, layer, lowered, ...(kept.ok ? [kept.value] : [])]) s.delete();
  return missing;
}

/**
 * Registers the label seam cases of one connector style. `undefined` is the
 * default integral dovetail. Call once at the top level of a test file.
 */
export function runLabelSeamCases(style: ResolvedBaseplateParams['connectorStyle']): void {
  setupConnectorSampleKernel();

  describe('connectorSample — fit-sample tray', () => {
    // The default nozzle, and the largest, where the openings reach furthest in.
    it.each([0.4, 1.0].map((nozzle) => [style, nozzle] as const))(
      'keeps every label off the seam openings (%s, %s mm nozzle)',
      (connectorStyle, nozzleSizeMm) => {
        const pieces = buildConnectorSampleTray(defaults({ nozzleSizeMm, connectorStyle }));
        // Two coupons per offset come first; a key or clip tray adds its loose part after them.
        const coupons = pieces.slice(0, COUPONS_PER_TRAY);
        const labeled = coupons.filter((p) => getBounds(p).zMax > LABEL_DEPTH / 2).length;
        const missing = coupons.map((p) => unsupportedLabelMm3(p));
        for (const p of pieces) p.delete();
        expect(labeled).toBe(COUPONS_PER_TRAY);
        for (const v of missing) expect(v).toBeLessThan(0.01);
      },
      TEST_TIMEOUT_MS
    );
  });
}
