import { expect, it } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { gridUnits, mm } from '@/core/types';
import type { StoredBaseplateParams } from '@/core/types';
import { layoutGenerationInput } from '@/features/baseplate/utils/layoutGenerationInput';
import { onePieceCutsOuterSlots } from '@/features/baseplate/utils/outerSlots';
import { createTestLayout } from '@/test/testUtils';

const cuts = (patch: Partial<StoredBaseplateParams>): boolean =>
  onePieceCutsOuterSlots(
    layoutGenerationInput(
      createTestLayout(),
      {
        ...DEFAULT_BASEPLATE_PARAMS,
        syncWithLayout: false,
        baseplateWidth: gridUnits(4),
        baseplateDepth: gridUnits(4),
        connectorNubs: true,
        connectorStyle: 'dovetailKey',
        connectorSlotsAllEdges: true,
        paddingLeft: mm(12),
        paddingRight: mm(12),
        paddingFront: mm(12),
        paddingBack: mm(12),
        ...patch,
      },
      0.4
    ).params
  );

it.each(['paddingLeft', 'paddingRight', 'paddingFront', 'paddingBack'] as const)(
  'finds a slot when only %s is zero',
  (side) => {
    expect(cuts({})).toBe(false);
    expect(cuts({ [side]: mm(0) })).toBe(true);
  }
);

it('needs a cell boundary along the side without a margin', () => {
  expect(cuts({ paddingLeft: mm(0), baseplateDepth: gridUnits(1) })).toBe(false);
  expect(cuts({ paddingFront: mm(0), baseplateDepth: gridUnits(1) })).toBe(true);
});

it('counts the bare edges behind detached margins, but not their own connector', () => {
  expect(cuts({ detachMargins: true })).toBe(true);
  expect(cuts({ detachMargins: true, detachMarginConnector: true })).toBe(false);
});
