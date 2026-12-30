import { describe, expect, it } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { gridUnits, mm } from '@/core/types';
import type { StoredBaseplateParams } from '@/core/types';
import { createTestLayout } from '@/test/testUtils';
import { getStaticTranslation } from '@/i18n';
import { connectorLockReason, connectorLocks, everyConnectorLock } from './connectorLocks';
import type { ConnectorLockInput } from './connectorLocks';
import { layoutGenerationInput } from './layoutGenerationInput';
import { computeBaseplateTiling } from './splitPlanner';

/** The locks of a plate this many cells large, on a 256 mm bed. */
function locksOf(
  width: number,
  depth: number,
  patch: Partial<StoredBaseplateParams> = {},
  facts: Partial<Pick<ConnectorLockInput, 'shaped' | 'stackActive' | 'snapClipFits'>> = {}
) {
  const stored: StoredBaseplateParams = {
    ...DEFAULT_BASEPLATE_PARAMS,
    syncWithLayout: false,
    baseplateWidth: gridUnits(width),
    baseplateDepth: gridUnits(depth),
    ...patch,
  };
  const input = layoutGenerationInput(createTestLayout(), stored, 0.4);
  const tiling = computeBaseplateTiling(input.params, input.bedWidthMm, input.bedDepthMm);
  return connectorLocks({
    stored,
    tiling,
    shaped: false,
    stackActive: false,
    snapClipFits: true,
    ...facts,
  });
}

describe('connectorLocks', () => {
  it('frees the key and the clip on a plate in one piece, under their other rules', () => {
    const integral = { dovetail: 'onePiece', puzzle: 'onePiece' };
    expect(locksOf(4, 4)).toEqual(integral);
    expect(everyConnectorLock(locksOf(4, 4))).toBeUndefined();
    expect(locksOf(4, 4, {}, { stackActive: true })).toEqual({
      ...integral,
      snapClip: 'snapClipNoStack',
    });
    expect(locksOf(4, 4, {}, { snapClipFits: false })).toEqual({
      ...integral,
      snapClip: 'snapClipTooThin',
    });
  });

  it('locks every style on a shaped plate in one piece', () => {
    const connector = { connectorNubs: true, connectorStyle: 'puzzle' } as const;
    const locks = locksOf(4, 4, connector, { shaped: true });
    expect(locks).toEqual({
      dovetail: 'onePiece',
      puzzle: 'onePiece',
      dovetailKey: 'onePiece',
      snapClip: 'onePiece',
    });
    expect(everyConnectorLock(locks)).toBe('onePiece');
    expect(everyConnectorLock({ ...locks, dovetailKey: undefined })).toBeUndefined();
  });

  it.each([true, undefined])(
    'does not say one piece when only the margins detach (their connector: %s)',
    (detachMarginConnector) => {
      const padding = { paddingFront: mm(12), paddingBack: mm(12) };
      const connector = { connectorNubs: true, connectorStyle: 'dovetailKey' } as const;
      const rails = { detachMargins: true, detachMarginConnector };
      const locks = locksOf(4, 4, { ...padding, ...connector, ...rails });
      expect(locks).toEqual({ dovetail: 'onlyMargins', puzzle: 'onlyMargins' });
      expect(locksOf(4, 4, { ...padding, ...connector })).toEqual({
        dovetail: 'onePiece',
        puzzle: 'onePiece',
      });
    }
  );

  it('offers every style on a split plate', () => {
    const locks = locksOf(10, 8);
    expect(locks).toEqual({});
    expect(everyConnectorLock(locks)).toBeUndefined();
  });

  it('locks the clip under a stack and on a thin plate, the stack first', () => {
    expect(locksOf(10, 8, {}, { snapClipFits: false })).toEqual({ snapClip: 'snapClipTooThin' });
    expect(locksOf(10, 8, {}, { snapClipFits: false, stackActive: true })).toEqual({
      snapClip: 'snapClipNoStack',
    });
  });

  it('locks a key and a clip where each seam is one cell long', () => {
    expect(locksOf(10, 1)).toEqual({ dovetailKey: 'noRoom', snapClip: 'noRoom' });
  });

  it('keeps the key where a detached margin has room for one', () => {
    const rails = {
      paddingFront: mm(12),
      paddingBack: mm(12),
      detachMargins: true,
      detachMarginConnector: true,
    };
    expect(locksOf(10, 1, rails)).toEqual({ snapClip: 'noRoom' });
  });
});

describe('connectorLockReason', () => {
  it('names the two switches that join detached margins, by their own labels', () => {
    expect(connectorLockReason('onlyMargins', getStaticTranslation)).toBe(
      'To join the margins, use “Add connector” under “Detach margins as separate pieces”.'
    );
  });

  it('says which plate connectors are for', () => {
    expect(connectorLockReason('onePiece', getStaticTranslation)).toBe(
      'This plate prints in one piece. Connectors join the pieces of a plate larger than your print bed.'
    );
  });
});
