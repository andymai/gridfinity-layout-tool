/**
 * Which parts a combined export ships, for each extra part alone and in
 * combinations. Every exporter here is stubbed to answer the way the real one
 * does: a piece when its own gate passes, and null when the design has no such
 * part. So the handler's decisions are the only thing under test.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { hasDetachableFeet } from '@/shared/types/bin';
import { shouldGenerateLid } from '@/shared/utils/lidCompatibility';
import type { BinParams } from '@/shared/types/bin';
import { shouldGenerateKnifeRest } from '@/shared/utils/knifeRestPlan';
import { planSlantSupport } from '@/shared/utils/slantPlan';
import { slottedHasDividers } from '@/shared/utils/slotMath';
import type { CombinedCompanion, ExportFormat } from '../../bridge/types';
import type * as WorkerContext from './workerContext';
import type * as LidOrchestrator from '../generators/lidOrchestrator';
import type * as FeetOrchestrator from '../generators/detachableFeetOrchestrator';
import type * as SlideOrchestrator from '../generators/slideOrchestrator';
import type * as KnifeRestBuilder from '../generators/knifeRestBuilder';
import type * as SlantSupportBuilder from '../generators/slantSupportBuilder';
import type * as DividerExport from '../generators/dividerExport';
import { buildParams } from '../generators/__kernel-tests__/scenarioTypes';
import { knifeBlock } from '../generators/scenarios/knifeBlock';

const outcome = vi.hoisted(() => ({
  current: null as { value?: unknown; error?: unknown } | null,
}));

const piece = (label: string) => ({ data: new ArrayBuffer(4), fileName: `${label}.stl` });

vi.mock('../wasmInstantiator', () => ({
  ensureDesignFonts: vi.fn(async () => undefined),
  ensureFontsLoaded: vi.fn(async () => undefined),
}));

vi.mock('./workerContext', async (importOriginal) => ({
  ...(await importOriginal<typeof WorkerContext>()),
  runExport: vi.fn(async (_requestId: string, _type: string, build: () => Promise<unknown>) => {
    try {
      outcome.current = { value: await build() };
    } catch (error) {
      outcome.current = { error };
    }
  }),
  reportProgress: vi.fn(),
}));

vi.mock('../generators/binGenerator', () => ({
  exportBin: vi.fn(async () => ({ data: new ArrayBuffer(8), faceGroups: [] })),
}));

vi.mock('../generators/dividerExport', async (importOriginal) => ({
  ...(await importOriginal<typeof DividerExport>()),
  exportDividerPiecesSeparately: vi.fn(async () => [
    { data: new ArrayBuffer(4), label: 'dividers' },
  ]),
}));

vi.mock('../generators/lidOrchestrator', async (importOriginal) => ({
  ...(await importOriginal<typeof LidOrchestrator>()),
  exportLidPieces: vi.fn(async (params: BinParams) =>
    shouldGenerateLid(params)
      ? { pieces: [{ ...piece('lid'), label: 'lid' }], lidFaceGroups: [] }
      : { pieces: [] }
  ),
}));

vi.mock('../generators/detachableFeetOrchestrator', async (importOriginal) => ({
  ...(await importOriginal<typeof FeetOrchestrator>()),
  exportDetachableFeet: vi.fn(async (params: BinParams) =>
    hasDetachableFeet(params.base) ? piece('feet') : null
  ),
}));

vi.mock('../generators/slideOrchestrator', async (importOriginal) => {
  const original = await importOriginal<typeof SlideOrchestrator>();
  return {
    ...original,
    exportSlideTrayPieces: vi.fn(async (params: BinParams) =>
      original.shouldGenerateSlideTray(params)
        ? [{ ...piece('slide-tray'), label: 'slide-tray' }]
        : []
    ),
  };
});

vi.mock('../generators/knifeRestBuilder', async (importOriginal) => ({
  ...(await importOriginal<typeof KnifeRestBuilder>()),
  exportKnifeRestPieces: vi.fn(async (params: BinParams) =>
    shouldGenerateKnifeRest(params) ? [{ ...piece('knife-rest'), label: 'knife-rest' }] : []
  ),
}));

vi.mock('../generators/slantSupportBuilder', async (importOriginal) => ({
  ...(await importOriginal<typeof SlantSupportBuilder>()),
  exportSlantSupport: vi.fn(async (params: BinParams) =>
    planSlantSupport(params) ? piece('slant-support') : null
  ),
}));

import { shouldGenerateSlideTray } from '../generators/slideOrchestrator';
import { handleExportCombined } from './exportHandler';

const PLAIN: BinParams = { ...DEFAULT_BIN_PARAMS, width: 3, depth: 2, height: 6 };

/** One design per extra part, with that part and no other. */
const ONLY: Record<CombinedCompanion, BinParams> = {
  dividers: { ...PLAIN, style: 'slotted' },
  lid: { ...PLAIN, lid: { ...PLAIN.lid, enabled: true } },
  feet: { ...PLAIN, base: { ...PLAIN.base, feet: 'detachable' } },
  'slide-tray': { ...PLAIN, slide: { ...PLAIN.slide, enabled: true } },
  'knife-rest': buildParams({ ...knifeBlock[1].params, knifeRest: { enabled: true } }),
  'slant-support': {
    ...PLAIN,
    width: 1,
    slant: { angleDeg: 45, side: 'right', endSupport: true },
  },
};

const PARTS = Object.keys(ONLY) as CombinedCompanion[];

function partsOf(params: BinParams): CombinedCompanion[] {
  const has: Record<CombinedCompanion, boolean> = {
    dividers: params.style === 'slotted' && slottedHasDividers(params.slotConfig),
    lid: shouldGenerateLid(params),
    feet: hasDetachableFeet(params.base),
    'slide-tray': shouldGenerateSlideTray(params),
    'knife-rest': shouldGenerateKnifeRest(params),
    'slant-support': planSlantSupport(params) !== null,
  };
  return PARTS.filter((part) => has[part]);
}

async function labels(
  params: BinParams,
  format: ExportFormat = 'stl',
  separatePieces?: boolean
): Promise<string[]> {
  await handleExportCombined({
    type: 'EXPORT_COMBINED',
    payload: { params, requestId: 'r', format, separatePieces },
  });
  const result = outcome.current;
  if (!result || 'error' in result) throw new Error(`export failed: ${String(result?.error)}`);
  const value = result.value as { pieces: { label: string }[] };
  return value.pieces.map((p) => p.label);
}

const SLIDE_TRAY = ONLY['slide-tray'];

/** Designs with more than one extra part. */
const COMBINATIONS: Record<string, BinParams> = {
  'a slide tray and a lid': { ...SLIDE_TRAY, lid: { ...PLAIN.lid, enabled: true } },
  'a slide tray and feet': { ...SLIDE_TRAY, base: { ...PLAIN.base, feet: 'detachable' } },
  'a slide tray, a lid and feet': {
    ...SLIDE_TRAY,
    lid: { ...PLAIN.lid, enabled: true },
    base: { ...PLAIN.base, feet: 'detachable' },
  },
  'dividers, a lid and feet': {
    ...ONLY.dividers,
    lid: { ...PLAIN.lid, enabled: true },
    base: { ...PLAIN.base, feet: 'detachable' },
  },
  'a knife rest and a lid': {
    ...ONLY['knife-rest'],
    lid: { ...PLAIN.lid, enabled: true },
  },
  'a knife rest and feet': {
    ...ONLY['knife-rest'],
    base: { ...ONLY['knife-rest'].base, feet: 'detachable' },
  },
};

describe('handleExportCombined: the parts it ships', () => {
  beforeEach(() => {
    outcome.current = null;
  });

  it.each(PARTS)('has a design whose only extra part is the %s', (part) => {
    expect(partsOf(ONLY[part])).toEqual([part]);
  });

  it.each(PARTS)('ships the %s when it is the only extra part', async (part) => {
    expect(await labels(ONLY[part])).toEqual(['bin', part]);
  });

  it.each(PARTS)('ships the %s as its own STEP piece under separatePieces', async (part) => {
    expect(await labels(ONLY[part], 'step', true)).toEqual(['bin', part]);
  });

  it.each(Object.entries(COMBINATIONS))('ships every part of %s', async (_name, params) => {
    const parts = partsOf(params);
    expect(parts.length).toBeGreaterThan(1);
    expect(await labels(params)).toEqual(['bin', ...parts]);
  });

  it('ships the bin alone when the design has no extra part', async () => {
    expect(partsOf(PLAIN)).toEqual([]);
    expect(await labels(PLAIN)).toEqual(['bin']);
  });
});
