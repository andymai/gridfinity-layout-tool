/**
 * A collab room compares the owner's layout with a copy fetched from the share
 * by fingerprint. The share keeps only some layout fields, so the fingerprint
 * must cover only those, or a copy with the same public content reads as a
 * different layout and replaces the room.
 */
import { describe, expect, it } from 'vitest';

import {
  isValidationError,
  SHARE_CONSTRAINTS,
  validateShareLayout,
  withoutLibraryPlacement,
} from './validation.js';
import { CONSTRAINTS, STAGING_ID } from '@/core/constants';
import { binAddSchema } from '@/core/cqrs/validation/schemas';
import type { Layout } from '@/core/types';
import { baseplateDesignId, binId, heightUnits, mm } from '@/core/types';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import {
  createAssemblyPartNode,
  DEFAULT_ASSEMBLY_STRUCTURE,
  DEFAULT_PART_TRANSFORM,
} from '@/shared/items/assembly/descriptor';
import { createDefaultEnvelope } from '@/shared/items/defaultEnvelope';
import { assemblyDesignHeight } from '@/shared/types/assemblyPlacement';
import { validateImport } from '@/shared/utils/validationImport';
import { roomLayoutFingerprint } from '@/shared/utils/roomLinkStamp';
import { createTestBin, createTestLayout } from '@/test/testUtils';

function throughShare(layout: Layout): Layout {
  const stored = validateShareLayout(layout, JSON.stringify(layout).length);
  if (isValidationError(stored)) throw new Error(stored.error.message);
  const fetched = JSON.parse(JSON.stringify(withoutLibraryPlacement(stored.layout))) as unknown;
  const imported = validateImport(fetched);
  if (!imported.valid || !imported.layout) throw new Error(imported.errors.join('; '));
  return imported.layout;
}

describe('room fingerprint across a share round trip', () => {
  it('is the same for the owner layout and the copy a visitor fetches', () => {
    const owner: Layout = {
      ...createTestLayout({
        bins: [createTestBin({ id: binId('a'), label: 'Screws', notes: 'M3' })],
      }),
      printBedDepth: mm(220),
      gridUnitMmY: mm(40),
      magnetAnchor: 'center',
      lowProfileBase: true,
      purpose: 'workshop',
      folderId: 'folder_1_abc',
      activeBaseplateId: baseplateDesignId('bp-1'),
    };

    expect(roomLayoutFingerprint(throughShare(owner))).toBe(roomLayoutFingerprint(owner));
  });
});

describe('the height of a bin in a layout', () => {
  const withBinHeight = (height: number): Layout =>
    createTestLayout({
      bins: [createTestBin({ layerId: STAGING_ID, height: heightUnits(height) })],
    });

  const riser = createAssemblyPartNode('riser', 'riser', DEFAULT_PART_TRANSFORM);
  const workshopHeight = assemblyDesignHeight(
    createDefaultEnvelope(DEFAULT_BIN_PARAMS.featureColors),
    {
      ...DEFAULT_ASSEMBLY_STRUCTURE,
      parts: [{ ...riser, params: { ...riser.params, stepCount: 6, stepHeight: 60 } }],
    }
  );

  it.each([
    ['a share link', undefined],
    ['sync', Infinity],
  ])('lets a Workshop design of 53 units through the check for %s', (_name, maxBinSide) => {
    expect(workshopHeight).toBe(53);
    const checked = validateShareLayout(withBinHeight(workshopHeight), 1000, maxBinSide);
    if (isValidationError(checked)) throw new Error(checked.error.message);
    expect(checked.layout.bins[0].height).toBe(53);
  });

  it('gives a visitor the tall bin of a shared layout', () => {
    expect(throughShare(withBinHeight(workshopHeight)).bins[0].height).toBe(53);
  });

  it('has the same limits in the app and on the server', () => {
    expect(SHARE_CONSTRAINTS.BIN_HEIGHT_MIN).toBe(CONSTRAINTS.MIN_STORED_BIN_HEIGHT);
    expect(SHARE_CONSTRAINTS.BIN_HEIGHT_MAX).toBe(CONSTRAINTS.MAX_STORED_BIN_HEIGHT);
  });

  it.each([
    [CONSTRAINTS.MAX_STORED_BIN_HEIGHT, true],
    [CONSTRAINTS.MAX_STORED_BIN_HEIGHT + 1, false],
  ])('gives one answer in each check for %d units', (height, valid) => {
    const layout = withBinHeight(height);
    const { id: _id, ...bin } = layout.bins[0];
    expect(validateShareLayout(layout, 1000).valid).toBe(valid);
    expect(validateImport(layout).valid).toBe(valid);
    expect(binAddSchema.safeParse(bin).success).toBe(valid);
  });
});
