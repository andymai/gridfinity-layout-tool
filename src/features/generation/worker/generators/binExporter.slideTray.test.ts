// @vitest-environment node
/**
 * The sliding tray as a combined-export piece, on a design whose only extra
 * part is the tray. A tray left out of the export still leaves a valid bin
 * file, so each claim here reads the exported buffer back and measures it.
 */
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { importSTEP, intersect, measureVolume, mesh, translate, isOk as isBrepOk } from 'brepjs';
import type { Shape3D, ValidSolid } from 'brepjs';
import { isOk } from '@/core/result';
import { parseSTLBinary } from '@/shared/generation/stlParser';
import { GRIDFINITY_SPEC, socketHeightMm } from '@/shared/printSettings/gridfinityGeometry';
import type { BinParams, PullTabOuterWall } from '@/shared/types/bin';
import { DEFAULT_PULL_TAB, pullTabWallFields } from '@/shared/utils/pullTabPlan';
import { resolveSlideGeometry } from '@/shared/utils/slideGeometry';
import type { ExportFormat } from '../../bridge/types';
import { handleExportCombined } from '../handlers/exportHandler';
import { setKernelInitialized } from '../handlers/workerContext';
import { initBrepjs, getKernelName } from './__kernel-tests__/wasmInit';
import { buildParams } from './__kernel-tests__/scenarioTypes';
import { boundingBox } from './__kernel-tests__/meshAssertions';
import type { BoundingBox } from './__kernel-tests__/meshAssertions';
import { exportBin } from './binGenerator';
import { getLastSolid } from './shapeCache';
import { buildSeatedSlideTray, slideInputForParams } from './slideOrchestrator';
import { slideTray } from './scenarios/slideTray';

beforeAll(async () => {
  await initBrepjs();
  setKernelInitialized(getKernelName(), false, 1);
}, 60000);

afterEach(() => {
  vi.unstubAllGlobals();
});

interface Piece {
  readonly data: ArrayBuffer;
  readonly label: string;
}

function asPost(value: unknown): { type?: unknown; error?: unknown; pieces?: unknown } {
  return typeof value === 'object' && value !== null ? value : {};
}

async function exportCombined(
  params: BinParams,
  format: ExportFormat,
  separatePieces?: boolean
): Promise<readonly Piece[]> {
  const posts: unknown[] = [];
  vi.stubGlobal('self', {
    postMessage: (response: unknown): void => {
      posts.push(response);
    },
  });
  await handleExportCombined({
    type: 'EXPORT_COMBINED',
    payload: {
      requestId: 'slide-tray-combined',
      params,
      format,
      ...(separatePieces === true ? { separatePieces: true } : {}),
    },
  });
  const failure = posts.map(asPost).find((p) => p.type === 'ERROR');
  if (failure) throw new Error(String(failure.error));
  const result = posts.map(asPost).find((p) => p.type === 'COMBINED_EXPORT_RESULT');
  if (!result) throw new Error('handler posted no COMBINED_EXPORT_RESULT');
  return result.pieces as readonly Piece[];
}

function pieceLabeled(pieces: readonly Piece[], label: string): Piece {
  const piece = pieces.find((p) => p.label === label);
  if (!piece) throw new Error(`no piece '${label}' (got ${pieces.map((p) => p.label).join(', ')})`);
  return piece;
}

function stlVertices(data: ArrayBuffer): Float32Array {
  const parsed = parseSTLBinary(data);
  if (!isOk(parsed)) throw new Error('exported STL did not parse');
  return parsed.value.vertices;
}

function stlBox(data: ArrayBuffer): BoundingBox {
  return boundingBox(stlVertices(data));
}

/** The box around the vertices that `keep` picks by height and depth. */
function stlBand(data: ArrayBuffer, keep: (z: number, y: number) => boolean): BoundingBox {
  const all = stlVertices(data);
  const kept: number[] = [];
  for (let i = 0; i < all.length; i += 3) {
    if (keep(all[i + 2], all[i + 1])) kept.push(all[i], all[i + 1], all[i + 2]);
  }
  return boundingBox(Float32Array.from(kept));
}

async function withStep<T>(data: ArrayBuffer, read: (shape: Shape3D) => T): Promise<T> {
  const result = await importSTEP(new Blob([data]));
  if (!isBrepOk(result)) throw new Error('STEP re-import failed');
  const shape = result.value as Shape3D;
  try {
    return read(shape);
  } finally {
    shape.delete();
  }
}

function stepBox(data: ArrayBuffer): Promise<BoundingBox> {
  return withStep(data, (shape) => {
    const m = mesh(shape, { tolerance: 0.05, angularTolerance: 10 });
    return boundingBox(
      m.vertices instanceof Float32Array ? m.vertices : new Float32Array(m.vertices)
    );
  });
}

function stepVolume(data: ArrayBuffer): Promise<number> {
  return withStep(data, (shape) => {
    const volume = measureVolume(shape);
    if (!isBrepOk(volume)) throw new Error('measureVolume failed');
    return volume.value;
  });
}

function scenarioParams(name: string): BinParams {
  const scenario = slideTray.find((s) => s.name === name);
  if (!scenario) throw new Error(`no slide tray scenario '${name}'`);
  return buildParams(scenario.params);
}

function trayOf(params: BinParams) {
  const { tray } = resolveSlideGeometry(slideInputForParams(params));
  if (!tray) throw new Error('expected the design to have a tray');
  return tray;
}

const interior = scenarioParams('interior ledges on a tall bin');
const rim = scenarioParams('rim track on a lipped bin');
// The 20mm default tray on the tall bin reaches up into the lip's taper, so
// the seating check uses a tray that stays below it.
const shortInterior: BinParams = { ...interior, slide: { ...interior.slide, trayDepthMm: 15 } };
// A one-sided overhang moves the cavity, and the rail with it, off the origin.
const overhung: BinParams = {
  ...shortInterior,
  overhang: { enabled: true, left: 6, right: 0, front: 4, back: 0, feet: false },
};

// Any wider and the tray meets the round corners of the cavity.
const snugInterior: BinParams = {
  ...shortInterior,
  width: 2,
  base: { ...shortInterior.base, stackingLip: false },
  overhang: { enabled: true, left: 0, right: 5.6, front: 0, back: 0, feet: false },
  slide: { ...shortInterior.slide, trayWidthUnits: 2 },
};

// The fillet asks for more than the cavity can round, so its corners stop short of the tray.
const filletedInterior: BinParams = {
  ...shortInterior,
  width: 2,
  depth: 0.5,
  interiorFilletMm: 15,
  slide: { ...shortInterior.slide, trayWidthUnits: 1.5 },
};

const columns = (cells: number[], dividerHeight?: number): BinParams['compartments'] => ({
  ...shortInterior.compartments,
  cols: cells.length,
  rows: 1,
  cells,
  ...(dividerHeight === undefined ? {} : { dividerHeight }),
});

// The tray fills the cavity, above dividers whose round corners it would meet lower down.
const overDividers: BinParams = {
  ...snugInterior,
  interiorFilletMm: 8,
  compartments: columns([0, 1], 12),
};

// The tray stands in the wide compartment, as close to its dividers as it fits.
const narrowTray: BinParams = {
  ...shortInterior,
  width: 2,
  slide: { ...shortInterior.slide, trayWidthUnits: 1.5 },
};
const wideMiddle = [0, ...Array.from({ length: 11 }, () => 1)];
const besideDivider: BinParams = { ...narrowTray, compartments: columns(wideMiddle) };
const besideRoundDivider: BinParams = { ...besideDivider, interiorFilletMm: 2.5 };

const movedDivider = (
  { width, depth, trayDepthMm }: { width: number; depth: number; trayDepthMm: number },
  compartments: BinParams['compartments'],
  moved: { offset: number; rakeDeg?: number }
): BinParams => ({
  ...shortInterior,
  width,
  depth,
  height: 6,
  base: { ...shortInterior.base, style: 'flat', stackingLip: false },
  slide: { ...shortInterior.slide, trayWidthUnits: 0.5, railDropMm: 21, trayDepthMm },
  compartments: {
    ...compartments,
    dividerOverrides: [
      {
        compartmentA: 0,
        compartmentB: 1,
        offsetStart: moved.offset,
        offsetEnd: moved.offset,
        rakeDeg: moved.rakeDeg ?? 0,
      },
    ],
  },
});
// These dividers cross the middle above the tray and below it.
const underLeaningDivider = movedDivider({ width: 3, depth: 2, trayDepthMm: 5 }, columns([0, 1]), {
  offset: 0,
  rakeDeg: 45,
});
const underShiftedLean = movedDivider({ width: 3, depth: 2, trayDepthMm: 3 }, columns([0, 1, 2]), {
  offset: 15,
  rakeDeg: -30,
});
// The shallow bin keeps the fillet at its moved divider smaller than asked for.
const besideMovedFillet: BinParams = {
  ...movedDivider({ width: 2, depth: 0.5, trayDepthMm: 5 }, columns([0, 1, 1, 1]), { offset: 0.1 }),
  interiorFilletMm: 15,
};
const throughJog = movedDivider(
  { width: 3, depth: 2, trayDepthMm: 10 },
  { ...columns([0, 1, 1, 2, 1, 1]), cols: 3, rows: 2 },
  { offset: 32 }
);

// The divider would meet the tray only in front of it and behind it.
const besideAngledDivider: BinParams = {
  ...underLeaningDivider,
  slide: { ...underLeaningDivider.slide, clearanceMm: 1.5, railProtrusionMm: 3 },
  compartments: {
    ...columns([0, 1]),
    dividerOverrides: [{ compartmentA: 0, compartmentB: 1, offsetStart: -9.9, offsetEnd: -50.5 }],
  },
};
const besideAddedAngledDivider: BinParams = {
  ...besideAngledDivider,
  compartments: { ...besideAngledDivider.compartments, dividerHeight: 30 },
};
// An angled divider between two rows goes past its cells by a part of its thickness.
const pastAngledRow: BinParams = {
  ...underLeaningDivider,
  overhang: { enabled: true, left: 0, right: 3, front: 0, back: 0, feet: false },
  slide: { ...underLeaningDivider.slide, trayWidthUnits: 1 },
  compartments: {
    ...columns([0, 1, 1, 2, 1, 1]),
    cols: 3,
    rows: 2,
    thickness: 2,
    dividerOverrides: [
      { compartmentA: 0, compartmentB: 1, offsetStart: -2, offsetEnd: -2 },
      { compartmentA: 1, compartmentB: 2, offsetStart: -2, offsetEnd: -2 },
      { compartmentA: 0, compartmentB: 2, offsetStart: -10, offsetEnd: 10 },
    ],
  },
};

const overhungRim: BinParams = { ...rim, overhang: overhung.overhang };

const lipless = scenarioParams('rim track without a stacking lip');
const pullTabRim = (walls: PullTabOuterWall[]): BinParams => ({
  ...rim,
  width: 0.5,
  pullTab: {
    ...DEFAULT_PULL_TAB,
    ...pullTabWallFields(walls),
    enabled: true,
    thickness: 4,
  },
});
const shortSpacerRim: BinParams = {
  ...lipless,
  height: 1,
  base: { ...lipless.base, spacer: true },
  slide: { ...lipless.slide, railProtrusionMm: 2 },
};
const shortFlatRim: BinParams = {
  ...lipless,
  height: 2,
  heightUnitMm: 3,
  base: { ...lipless.base, style: 'flat' },
  slide: { ...lipless.slide, railProtrusionMm: 5 },
};

describe('combined export: slide tray as the only extra part', () => {
  it.each([
    ['a lipped bin', rim],
    ['a bin without a lip', lipless],
    ['a bin with an overhang', overhungRim],
  ])(
    'keeps the guides of a rim track in the STL of %s',
    async (_name, params) => {
      const { data } = await exportBin(params, 'stl');
      const guideTop =
        socketHeightMm(params.base.lowProfile) +
        trayOf(params).restZ +
        params.slide.railThicknessMm;
      expect(stlBox(data).maxZ).toBeCloseTo(guideTop, 1);
    },
    180000
  );

  it.each(['front', 'back'] as const)(
    'keeps both guides where a pull tab thickens the %s wall',
    async (wall) => {
      const params = pullTabRim([wall]);
      const { data } = await exportBin(params, 'stl');
      const above = trayOf(params).restZ + socketHeightMm(params.base.lowProfile) + 1;
      const guides = stlBand(data, (z) => z > above);
      const outer = (params.depth * 42 - 0.5) / 2;
      expect(guides.minY).toBeCloseTo(-outer, 1);
      expect(guides.maxY).toBeCloseTo(outer, 1);
    },
    180000
  );

  it.each<{ walls: PullTabOuterWall[] }>([{ walls: ['left', 'right'] }, { walls: ['left'] }])(
    'runs a track to both ends of a bin with a pull tab on $walls',
    async ({ walls }) => {
      const params = pullTabRim(walls);
      const { data } = await exportBin(params, 'stl');
      const above = trayOf(params).restZ + socketHeightMm(params.base.lowProfile) + 1;
      // The tab itself rises past the rim, so only the rail walls count.
      const railWall = (params.depth * 42 - 0.5) / 2 - params.wallThickness - 0.01;
      const guides = stlBand(data, (z, y) => z > above && Math.abs(y) > railWall);
      const end = (params.width * 42 - 0.5) / 2 - GRIDFINITY_SPEC.BOX_CORNER_RADIUS;
      expect(guides.minX).toBeCloseTo(-end, 1);
      expect(guides.maxX).toBeCloseTo(end, 1);
    },
    180000
  );

  it('leaves the feet of a short spacer as they are without a track', async () => {
    const footDepth = async (params: BinParams): Promise<number> => {
      const { data } = await exportBin(params, 'stl');
      const feet = stlBand(data, (z) => z < socketHeightMm(false) - 0.1);
      return feet.maxY - feet.minY;
    };
    const withoutTrack = {
      ...shortSpacerRim,
      slide: { ...shortSpacerRim.slide, enabled: false },
    };
    expect(await footDepth(shortSpacerRim)).toBeCloseTo(await footDepth(withoutTrack), 2);
  }, 180000);

  it('keeps a wide rim track above the underside of a short flat bin', async () => {
    const { data } = await exportBin(shortFlatRim, 'stl');
    expect(stlBox(data).minZ).toBeCloseTo(0, 2);
  }, 180000);

  it('ships the tray as its own STL piece beside the bin', async () => {
    const tray = trayOf(interior);
    const pieces = await exportCombined(interior, 'stl');
    expect(pieces.map((p) => p.label)).toEqual(['bin', 'slide-tray']);

    // A piece that is the bin again spans the bin's 125.5mm, not the tray's.
    const box = stlBox(pieceLabeled(pieces, 'slide-tray').data);
    expect(box.maxX - box.minX).toBeCloseTo(tray.widthMm, 1);
    expect(box.maxY - box.minY).toBeCloseTo(tray.depthMm, 1);
    expect(box.minZ).toBeCloseTo(0, 1);
    expect(box.maxZ).toBeCloseTo(tray.heightMm, 1);
  }, 180000);

  it('puts the tray in the STEP compound with the bin', async () => {
    const tray = trayOf(interior);
    const [assembly] = await exportCombined(interior, 'step');
    expect(assembly.label).toBe('assembly');
    const parts = await exportCombined(interior, 'step', true);
    expect(parts.map((p) => p.label)).toEqual(['bin', 'slide-tray']);

    // The interior tray sits inside the bin's outline, so only the volume
    // shows that the compound holds it.
    const trayVolume = await stepVolume(pieceLabeled(parts, 'slide-tray').data);
    expect(trayVolume).toBeGreaterThan(0.1 * tray.widthMm * tray.depthMm * tray.wallMm);
    const binVolume = await stepVolume(pieceLabeled(parts, 'bin').data);
    expect(await stepVolume(assembly.data)).toBeCloseTo(binVolume + trayVolume, 0);
  }, 180000);

  it('seats the tray on its rim track in the STEP compound, as the preview does', async () => {
    const tray = trayOf(rim);
    const [assembly] = await exportCombined(rim, 'step');
    expect(assembly.label).toBe('assembly');

    // The preview stands the tray at the floor Z plus its rest Z. On a rim
    // track that puts its top above everything the bin carries.
    const seatedTop = socketHeightMm(rim.base.lowProfile) + tray.restZ + tray.heightMm;
    const box = await stepBox(assembly.data);
    expect(box.maxZ).toBeCloseTo(seatedTop, 1);
    expect(box.minZ).toBeCloseTo(0, 1);
  }, 180000);

  it.each([
    ['interior', shortInterior],
    ['rim', rim],
    ['overhung interior', overhung],
    ['snug interior', snugInterior],
    ['filleted interior', filletedInterior],
    ['interior above dividers', overDividers],
    ['interior beside a divider', besideDivider],
    ['interior beside a round divider', besideRoundDivider],
    ['interior under a leaning divider', underLeaningDivider],
    ['interior under a shifted and leaning divider', underShiftedLean],
    ['interior beside the fillet of a moved divider', besideMovedFillet],
    ['interior beside an angled divider', besideAngledDivider],
    ['interior beside an angled divider that ends below the rim', besideAddedAngledDivider],
    ['overhung rim', overhungRim],
  ])(
    'rests the seated tray on its %s rail, clear of the bin',
    async (_mount, params) => {
      await exportBin(params, 'step');
      const bin = getLastSolid();
      if (!bin) throw new Error('exportBin left no solid');
      const tray = buildSeatedSlideTray(params);
      if (!tray) throw new Error('expected a seated tray');
      // Half a millimetre lower, the tray sinks into the rail it rests on.
      const lowered = translate(tray, [0, 0, -0.5]);
      try {
        expect(overlapMm3(bin, tray)).toBeLessThan(1);
        expect(overlapMm3(bin, lowered)).toBeGreaterThan(10);
      } finally {
        tray.delete();
        lowered.delete();
      }
    },
    180000
  );
});

describe('an interior tray that the bin has no room for', () => {
  const twoRows: BinParams['compartments'] = { ...columns([0, 1]), cols: 1, rows: 2 };
  it.each<[string, BinParams, number]>([
    ['a divider through the middle', { ...narrowTray, compartments: columns([0, 1]) }, 50],
    ['a divider along the tray', { ...narrowTray, compartments: twoRows }, 50],
    ['the round corner beside a divider', { ...besideDivider, interiorFilletMm: 9 }, 50],
    ['the wall that joins a moved divider to the next', throughJog, 50],
    ['the end of an angled divider between two rows', pastAngledRow, 0.1],
  ])(
    'is refused for %s, which it would cut into',
    async (_what, params, overlap) => {
      expect(resolveSlideGeometry(slideInputForParams(params)).rejection).toBe(
        'tray-meets-divider'
      );

      // The same tray, as it would stand there.
      const undivided = { ...params, interiorFilletMm: 0, compartments: columns([0]) };
      const tray = buildSeatedSlideTray(undivided);
      if (!tray) throw new Error('expected a seated tray');
      await exportBin(params, 'step');
      const bin = getLastSolid();
      if (!bin) throw new Error('exportBin left no solid');
      try {
        expect(overlapMm3(bin, tray)).toBeGreaterThan(overlap);
      } finally {
        tray.delete();
      }
    },
    180000
  );
});

function overlapMm3(a: Shape3D, b: Shape3D): number {
  const result = intersect(a as ValidSolid, b as ValidSolid);
  if (!isBrepOk(result)) throw new Error('intersect failed');
  try {
    const volume = measureVolume(result.value);
    if (!isBrepOk(volume)) throw new Error('measureVolume failed');
    return volume.value;
  } finally {
    result.value.delete();
  }
}
