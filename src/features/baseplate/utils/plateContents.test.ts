// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { gridUnits, mm } from '@/core/types';
import type { StoredBaseplateParams } from '@/core/types';
import { buildSTLBufferFromIndexed } from '@/shared/generation/export';
import { buildBaseplateExportPieces } from '@/features/baseplate/utils/buildBaseplateExportPieces';
import type { BaseplateExportBridge } from '@/features/baseplate/utils/buildBaseplateExportPieces';
import { layoutGenerationInput } from '@/features/baseplate/utils/layoutGenerationInput';
import { plateContents } from '@/features/baseplate/utils/plateContents';
import type { PlateContents } from '@/features/baseplate/utils/plateContents';
import { computeBaseplateTiling } from '@/features/baseplate/utils/splitPlanner';
import {
  planStackPrint,
  stackHeightCap,
  stackedPlateHeightMm,
} from '@/features/baseplate/utils/stackPrint';

const BED = 180;
const STACK_COPIES = 3;
const PRINT_SETTINGS = {
  nozzleSizeMm: 0.4,
  layerHeightMm: 0.2,
  infillPercent: 15,
  maxPrintHeightMm: 250,
};
const STL = buildSTLBufferFromIndexed(
  new Float32Array([0, 0, 0, 40, 0, 0, 0, 40, 0]),
  new Float32Array(9),
  new Uint32Array([0, 1, 2])
);

const reply = () => Promise.resolve({ data: STL, fileName: '', format: 'stl' });
const BRIDGE = {
  exportBaseplate: reply,
  exportConnectorKey: reply,
  exportMargin: reply,
} as unknown as BaseplateExportBridge;

/** What the export really holds, by the names of its parts. */
async function exported(baseplateParams: StoredBaseplateParams): Promise<PlateContents> {
  const { pieces } = await buildBaseplateExportPieces(BRIDGE, null, {
    baseplateParams,
    drawerWidth: 10,
    drawerDepth: 7,
    gridUnitMm: 42,
    fractionalEdgeX: 'end',
    fractionalEdgeY: 'end',
    printBedWidthMm: BED,
    printBedDepthMm: BED,
    format: 'stl',
    fileNameConfig: { style: 'descriptive', customName: '', format: '3mf' },
    printSettings: PRINT_SETTINGS,
  });
  const count = (matches: (label: string) => boolean): number =>
    pieces.filter(({ label }) => matches(label)).reduce((sum, { copies }) => sum + copies, 0);
  const isStrip = (label: string): boolean => label.startsWith('margin-');
  const plates = count((label) => label !== 'key' && label !== 'clip' && !isStrip(label));
  const stacked = baseplateParams.stackPrint?.enabled === true;
  return {
    pieces: stacked ? 0 : plates,
    stacks: stacked ? plates : 0,
    keys: count((label) => label === 'key'),
    clips: count((label) => label === 'clip'),
    strips: count(isStrip),
  };
}

function named(baseplateParams: StoredBaseplateParams): PlateContents {
  const { params } = layoutGenerationInput(
    {
      drawer: { width: gridUnits(10), depth: gridUnits(7) },
      gridUnitMm: mm(42),
      printBedSize: mm(BED),
    },
    baseplateParams,
    PRINT_SETTINGS.nozzleSizeMm
  );
  const tiling = computeBaseplateTiling(params, BED, BED);
  if (baseplateParams.stackPrint?.enabled !== true) return plateContents(tiling, params, null);
  const cap = stackHeightCap(PRINT_SETTINGS.maxPrintHeightMm, stackedPlateHeightMm(false), 0.2);
  const count = planStackPrint(tiling, params, STACK_COPIES, cap, false).length;
  return plateContents(tiling, params, { count, copies: STACK_COPIES });
}

const STRIPS = { paddingLeft: mm(10), paddingRight: mm(10), detachMargins: true };
const STACK = { enabled: true, gapMm: mm(0.2), copies: STACK_COPIES };

describe('plateContents', () => {
  it.each<[string, Partial<StoredBaseplateParams>, readonly (keyof PlateContents)[]]>([
    ['loose pieces', {}, ['pieces']],
    [
      'pieces with snap clips and strips',
      { connectorNubs: true, connectorStyle: 'snapClip', ...STRIPS },
      ['pieces', 'clips', 'strips'],
    ],
    [
      'pieces with puzzle keys, some of them for the strips',
      {
        connectorNubs: true,
        connectorStyle: 'dovetailKey',
        detachMarginConnector: true,
        ...STRIPS,
      },
      ['pieces', 'keys', 'strips'],
    ],
    [
      'stacks, with the keys and strips of each set',
      { connectorNubs: true, connectorStyle: 'dovetailKey', stackPrint: STACK, ...STRIPS },
      ['stacks', 'keys', 'strips'],
    ],
  ])('counts what the export holds: %s', async (_case, overrides, present) => {
    const stored = { ...DEFAULT_BASEPLATE_PARAMS, ...overrides };
    const contents = named(stored);
    expect(contents).toEqual(await exported(stored));
    const kinds = (Object.keys(contents) as (keyof PlateContents)[]).filter(
      (kind) => contents[kind] > 0
    );
    expect(kinds).toEqual(present);
  });
});
