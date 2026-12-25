import { describe, expect, it } from 'vitest';
import { unzipSync } from 'fflate';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { mm } from '@/core/types';
import { FORMAT_MIME_TYPES } from '@/shared/generation/exportUtils';
import { DEFAULT_PRINT_SETTINGS } from '@/shared/printSettings';
import { createTestLayout } from '@/test/testUtils';
import type { BaseplateExportPieces } from './buildBaseplateExportPieces';
import { baseplateDownload, layoutBaseplateExportInput } from './layoutBaseplateExport';

const bytes = (text: string): ArrayBuffer => new TextEncoder().encode(text).buffer;

const exported = (overrides: Partial<BaseplateExportPieces>): BaseplateExportPieces => ({
  pieces: [{ data: bytes('solid a'), label: 'A1', copies: 1 }],
  guideText: '',
  baseNameNoExt: 'gridfinity-baseplate-3x2',
  extension: '.stl',
  ...overrides,
});

describe('layoutBaseplateExportInput', () => {
  it('takes the drawer and the bed from the layout, with the defaults of the page', () => {
    const layout = createTestLayout({ printBedSize: mm(220) });
    const input = layoutBaseplateExportInput(layout, {
      format: 'stl',
      fileNameConfig: { style: 'descriptive', customName: '', format: 'stl' },
      printSettings: DEFAULT_PRINT_SETTINGS,
    });
    expect(input).toMatchObject({
      baseplateParams: layout.baseplateParams ?? DEFAULT_BASEPLATE_PARAMS,
      drawerWidth: layout.drawer.width,
      drawerDepth: layout.drawer.depth,
      printBedWidthMm: 220,
      printBedDepthMm: 220,
      fractionalEdgeX: 'end',
      fractionalEdgeY: 'end',
      gridShiftX: 0,
      gridShiftY: 0,
      splitEnabled: true,
    });
  });
});

describe('baseplateDownload', () => {
  it('gives one plate with no guide as its own file', () => {
    const { blob, fileName } = baseplateDownload(exported({}), 'stl');
    expect(fileName).toBe('gridfinity-baseplate-3x2.stl');
    expect(blob.type).toBe(FORMAT_MIME_TYPES.stl);
  });

  it('gives pieces as a ZIP with the print guide', async () => {
    const { blob, fileName } = baseplateDownload(
      exported({
        pieces: [
          { data: bytes('solid a'), label: 'A1', copies: 1 },
          { data: bytes('solid b'), label: 'B1', copies: 1 },
        ],
        guideText: 'Print A1, then B1.',
      }),
      'stl'
    );
    expect(fileName).toBe('gridfinity-baseplate-3x2.zip');
    const entries = unzipSync(new Uint8Array(await blob.arrayBuffer()));
    expect(new TextDecoder().decode(entries['print-guide.txt'])).toBe('Print A1, then B1.');
    expect(Object.keys(entries).filter((name) => name.endsWith('.stl'))).toHaveLength(2);
  });
});
