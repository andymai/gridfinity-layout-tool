// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { gridUnits, mm } from '@/core/types';
import type { StoredBaseplateParams } from '@/core/types';
import { buildSTLBufferFromIndexed } from '@/shared/generation/export';
import type { ExportFileFormat } from '@/shared/types/bin';
import { buildBaseplateExportPieces } from '@/features/baseplate/utils/buildBaseplateExportPieces';
import type { BaseplateExportBridge } from '@/features/baseplate/utils/buildBaseplateExportPieces';
import { exportsAsZip } from '@/features/baseplate/utils/exportedParts';
import { baseplateDownload } from '@/features/baseplate/utils/layoutBaseplateExport';
import { layoutGenerationInput } from '@/features/baseplate/utils/layoutGenerationInput';
import { exportedParams, stackPrintActive } from '@/features/baseplate/utils/plateWarnings';
import { computeBaseplateTiling } from '@/features/baseplate/utils/splitPlanner';
import {
  planStackPrint,
  stackHeightCap,
  stackedPlateHeightMm,
} from '@/features/baseplate/utils/stackPrint';

const PRINT_SETTINGS = {
  nozzleSizeMm: 0.4,
  layerHeightMm: 0.2,
  infillPercent: 15,
  maxPrintHeightMm: 100,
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

interface Plate {
  readonly stored?: Partial<StoredBaseplateParams>;
  readonly bed?: number;
  readonly split?: boolean;
}

async function downloadedAsZip(plate: Plate, format: ExportFileFormat): Promise<boolean> {
  const { stored, bed = 256, split = true } = plate;
  const exported = await buildBaseplateExportPieces(BRIDGE, null, {
    baseplateParams: { ...DEFAULT_BASEPLATE_PARAMS, ...stored },
    drawerWidth: 4,
    drawerDepth: 4,
    gridUnitMm: 42,
    fractionalEdgeX: 'end',
    fractionalEdgeY: 'end',
    printBedWidthMm: bed,
    printBedDepthMm: bed,
    splitEnabled: split,
    format,
    fileNameConfig: { style: 'descriptive', customName: '', format },
    printSettings: PRINT_SETTINGS,
  });
  return baseplateDownload(exported, format).fileName.endsWith('.zip');
}

function shownAsZip(plate: Plate, format: ExportFileFormat): boolean {
  const { bed = 256, split = true } = plate;
  const stored = { ...DEFAULT_BASEPLATE_PARAMS, ...plate.stored };
  const { params } = layoutGenerationInput(
    {
      drawer: { width: gridUnits(4), depth: gridUnits(4) },
      gridUnitMm: mm(42),
      printBedSize: mm(bed),
    },
    exportedParams(stored, format),
    PRINT_SETTINGS.nozzleSizeMm,
    null,
    null,
    split
  );
  const tiling = computeBaseplateTiling(params, bed, bed);
  const cap = stackHeightCap(PRINT_SETTINGS.maxPrintHeightMm, stackedPlateHeightMm(false), 0.2);
  const stacks = stackPrintActive(stored, format)
    ? planStackPrint(tiling, params, stored.stackPrint?.copies ?? 1, cap, false).length
    : 0;
  return exportsAsZip({ tiling, params, split: split && tiling.isSplit, stacks });
}

const STRIPS = { paddingLeft: mm(20), paddingRight: mm(20), detachMargins: true };
const stackOf = (copies: number) => ({ stackPrint: { enabled: true, gapMm: mm(0.2), copies } });
const NEVER = { stl: false, '3mf': false, step: false };
const ALWAYS = { stl: true, '3mf': true, step: true };

describe('exportsAsZip', () => {
  it.each<[string, Plate, Record<ExportFileFormat, boolean>]>([
    ['a whole plate', {}, NEVER],
    ['a whole plate with attached margins', { stored: { ...STRIPS, detachMargins: false } }, NEVER],
    ['a whole plate with strips', { stored: STRIPS }, ALWAYS],
    ['one stack', { stored: stackOf(3) }, NEVER],
    ['some stacks', { stored: stackOf(40) }, { stl: true, '3mf': true, step: false }],
    ['one stack with strips', { stored: { ...STRIPS, ...stackOf(3) } }, ALWAYS],
    ['a split plate', { bed: 130 }, ALWAYS],
    ['a split plate in one stack', { bed: 130, stored: stackOf(1) }, ALWAYS],
    ['a plate over the bed that stays whole', { bed: 130, split: false }, NEVER],
    [
      'a plate over the bed that stays whole, with strips',
      { bed: 130, split: false, stored: STRIPS },
      ALWAYS,
    ],
    [
      'a whole plate with keys for its outer slots',
      {
        stored: {
          connectorNubs: true,
          connectorStyle: 'dovetailKey',
          connectorSlotsAllEdges: true,
        },
      },
      ALWAYS,
    ],
  ])('agrees with the download for %s', async (_case, plate, expected) => {
    for (const format of ['stl', '3mf', 'step'] as const) {
      expect(shownAsZip(plate, format), format).toBe(expected[format]);
      expect(await downloadedAsZip(plate, format), format).toBe(expected[format]);
    }
  });
});
