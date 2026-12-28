import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { useLayoutStore } from '@/core/store/layout';
import type { Layout } from '@/core/types';
import { validateImport } from '@/shared/utils/validationImport';
import type { ImportValidationResult } from '@/shared/utils/validationImport';
import { resetAllStores } from '@/test/testUtils';
import { readLayoutFile } from './readLayoutFile';

type Json = Record<string, unknown>;

const EXAMPLE = JSON.parse(readFileSync('docs/schemas/examples/layout-full.json', 'utf8')) as Json;

/** The parts of the baseplate that are objects, each with all its settings. */
const PARTS = {
  screwHoles: {
    enabled: true,
    diameter: 3.4,
    headStyle: 'countersink',
    headDiameter: 6,
    counterboreDepth: 2,
    screwsPerPiece: 4,
    edgeInsetCells: 0,
    cellCorner: 'outer',
  },
  mountMagnets: { enabled: true, diameter: 6, clearance: 0.1, depth: 2, perPiece: 4 },
  stackPrint: { enabled: true, gapMm: 0.2, copies: 2 },
  splitOverride: { cols: [2, 2], rows: [2, 1] },
  cornerRadii: { tl: 4, tr: 4, bl: 4, br: 4 },
};
type Part = keyof typeof PARTS;

const withPart = (name: Part, without?: string): Json => {
  const settings = Object.entries(PARTS[name]).filter(([key]) => key !== without);
  const plate = { ...(EXAMPLE.baseplateParams as Json), [name]: Object.fromEntries(settings) };
  return { ...EXAMPLE, baseplateParams: plate };
};

function layoutOf(checked: ImportValidationResult): Layout {
  if (!checked.valid) throw new Error(checked.errors.join(' '));
  return checked.layout;
}

describe('readLayoutFile', () => {
  beforeEach(resetAllStores);

  it('refuses what the import refuses', () => {
    expect(readLayoutFile({}).valid).toBe(false);
  });

  it.each(Object.keys(PARTS) as Part[])('keeps a complete part of the baseplate: %s', (name) => {
    expect(layoutOf(readLayoutFile(withPart(name))).baseplateParams?.[name]).toEqual(PARTS[name]);
  });

  it.each<[Part, string]>([
    ['mountMagnets', 'diameter'],
    ['stackPrint', 'gapMm'],
    ['splitOverride', 'rows'],
    ['cornerRadii', 'br'],
  ])('gives the baseplate as the app opens it, when a file has %s with no %s', (name, key) => {
    const raw = withPart(name, key);
    useLayoutStore.getState().importLayout(layoutOf(validateImport(raw)));
    expect(layoutOf(readLayoutFile(raw))).toEqual(useLayoutStore.getState().layout);
  });
});
