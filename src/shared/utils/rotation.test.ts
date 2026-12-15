import { describe, it, expect, afterEach } from 'vitest';
import {
  freeTurnUpdates,
  planBinTurn,
  quarterTurnUpdates,
  validateRotation,
  validateRotationInPlace,
  type RotationResult,
} from '@/shared/utils/rotation';
import { registerLinkedExcessResolver } from '@/shared/utils/collision';
import { registerLinkedSlantResolver } from '@/shared/utils/placedSlant';
import { createTestBin, createTestLayout } from '@/test/testUtils';
import { binId, designId, gridUnits, heightUnits, layerId } from '@/core/types';
import en from '@/i18n/locales/en';

function expectRotationValid(result: RotationResult): Extract<RotationResult, { valid: true }> {
  expect(result.valid).toBe(true);
  if (!result.valid) throw new Error(`Expected a valid rotation: ${result.messageKey}`);
  return result;
}

describe('validateRotation', () => {
  describe('valid rotations', () => {
    it('allows rotation when there is enough space', () => {
      const layout = createTestLayout();
      const bin = createTestBin({
        x: gridUnits(0),
        y: gridUnits(0),
        width: gridUnits(2),
        depth: gridUnits(3),
      });
      layout.bins = [bin];

      const result = validateRotation(bin, layout);

      expect(result.valid).toBe(true);
    });

    it('allows rotation of a square bin (no-op)', () => {
      const layout = createTestLayout();
      const bin = createTestBin({
        x: gridUnits(0),
        y: gridUnits(0),
        width: gridUnits(2),
        depth: gridUnits(2),
      });
      layout.bins = [bin];

      const result = validateRotation(bin, layout);

      expect(result.valid).toBe(true);
    });
  });

  describe('rotation exceeds bounds with smart repositioning', () => {
    it('finds nearby position when rotation would exceed drawer width', () => {
      const layout = createTestLayout({
        drawer: { width: gridUnits(10), depth: gridUnits(8), height: heightUnits(12) },
      });
      // 1x3 bin at column 8 - rotating to 3x1 would need columns 8-10, exceeding width
      // Smart rotation moves it left to column 7 where 3x1 fits (columns 7-9)
      const bin = createTestBin({
        x: gridUnits(8),
        y: gridUnits(0),
        width: gridUnits(1),
        depth: gridUnits(3),
      });
      layout.bins = [bin];

      const result = validateRotation(bin, layout);

      const { movedTo } = expectRotationValid(result);
      expect(movedTo).toBeDefined();
      expect(movedTo?.x).toBe(7); // Moved left by 1 to fit
      expect(movedTo?.y).toBe(0); // Y unchanged
    });

    it('finds nearby position when rotation would exceed drawer depth', () => {
      const layout = createTestLayout({
        drawer: { width: gridUnits(10), depth: gridUnits(8), height: heightUnits(12) },
      });
      // 3x1 bin at row 6 - rotating to 1x3 would need rows 6-8, exceeding depth (8)
      // Smart rotation moves it to row 5 where 1x3 fits (rows 5-7)
      const bin = createTestBin({
        x: gridUnits(0),
        y: gridUnits(6),
        width: gridUnits(3),
        depth: gridUnits(1),
      });
      layout.bins = [bin];

      const result = validateRotation(bin, layout);

      const { movedTo } = expectRotationValid(result);
      expect(movedTo).toBeDefined();
      expect(movedTo?.x).toBe(0); // X unchanged
      expect(movedTo?.y).toBe(5); // Moved down by 1 to fit
    });

    it('allows rotation that stays within bounds (no move needed)', () => {
      const layout = createTestLayout({
        drawer: { width: gridUnits(10), depth: gridUnits(8), height: heightUnits(12) },
      });
      // 1x3 bin at column 7 - rotating to 3x1 uses columns 7-9 (within 10)
      const bin = createTestBin({
        x: gridUnits(7),
        y: gridUnits(0),
        width: gridUnits(1),
        depth: gridUnits(3),
      });
      layout.bins = [bin];

      const result = validateRotation(bin, layout);

      expect(expectRotationValid(result).movedTo).toBeUndefined(); // No move needed
    });

    it('allows rotation when bin fits at original position in small drawer', () => {
      const layout = createTestLayout({
        drawer: { width: gridUnits(3), depth: gridUnits(3), height: heightUnits(12) }, // Very small drawer
      });
      // 1x3 bin - rotating to 3x1 in a 3x3 drawer
      // A 3x1 rotated bin CAN fit at (0,0), (0,1), or (0,2)
      const bin = createTestBin({
        x: gridUnits(0),
        y: gridUnits(0),
        width: gridUnits(1),
        depth: gridUnits(3),
      });
      layout.bins = [bin];

      const result = validateRotation(bin, layout);

      expect(result.valid).toBe(true); // Fits at original position
    });
  });

  describe('rotation causes collision with smart repositioning', () => {
    it('finds nearby position when bin would collide with another bin', () => {
      const layout = createTestLayout();
      // 2x3 bin at (0,0) - rotating to 3x2 would occupy column 2
      const bin1 = createTestBin({
        id: binId('bin1'),
        x: gridUnits(0),
        y: gridUnits(0),
        width: gridUnits(2),
        depth: gridUnits(3),
      });
      // 1x1 bin at column 2 - would collide with rotated bin1 at original position
      // Smart rotation searches nearby and can move the bin to avoid collision
      const bin2 = createTestBin({
        id: binId('bin2'),
        x: gridUnits(2),
        y: gridUnits(0),
        width: gridUnits(1),
        depth: gridUnits(1),
      });
      layout.bins = [bin1, bin2];

      const result = validateRotation(bin1, layout);

      // Should find a valid position (e.g., moving up where there's no collision)
      expect(expectRotationValid(result).movedTo).toBeDefined();
    });

    it('allows rotation when adjacent bin does not overlap (no move needed)', () => {
      const layout = createTestLayout();
      // 2x3 bin at (0,0) - rotating to 3x2 would occupy columns 0-2, rows 0-1
      const bin1 = createTestBin({
        id: binId('bin1'),
        x: gridUnits(0),
        y: gridUnits(0),
        width: gridUnits(2),
        depth: gridUnits(3),
      });
      // 1x1 bin at column 3 - no collision after rotation
      const bin2 = createTestBin({
        id: binId('bin2'),
        x: gridUnits(3),
        y: gridUnits(0),
        width: gridUnits(1),
        depth: gridUnits(1),
      });
      layout.bins = [bin1, bin2];

      const result = validateRotation(bin1, layout);

      expect(expectRotationValid(result).movedTo).toBeUndefined(); // No move needed
    });

    it('allows rotation when adjacent bin is in different row (no move needed)', () => {
      const layout = createTestLayout();
      // 2x3 bin at (0,0) - rotating to 3x2 would occupy columns 0-2, rows 0-1
      const bin1 = createTestBin({
        id: binId('bin1'),
        x: gridUnits(0),
        y: gridUnits(0),
        width: gridUnits(2),
        depth: gridUnits(3),
      });
      // 1x1 bin at column 2, row 2 - no collision since rotated bin only uses rows 0-1
      const bin2 = createTestBin({
        id: binId('bin2'),
        x: gridUnits(2),
        y: gridUnits(2),
        width: gridUnits(1),
        depth: gridUnits(1),
      });
      layout.bins = [bin1, bin2];

      const result = validateRotation(bin1, layout);

      expect(expectRotationValid(result).movedTo).toBeUndefined(); // No move needed
    });

    it('fails rotation when completely surrounded by other bins', () => {
      const layout = createTestLayout({
        drawer: { width: gridUnits(4), depth: gridUnits(4), height: heightUnits(12) },
      });
      // 1x2 bin at (1,1) - rotating to 2x1 would need (1,1) to (2,1)
      // Surround with bins to block all nearby positions
      const bin1 = createTestBin({
        id: binId('bin1'),
        x: gridUnits(1),
        y: gridUnits(1),
        width: gridUnits(1),
        depth: gridUnits(2),
      });
      const blockers = [
        createTestBin({
          id: binId('block1'),
          x: gridUnits(0),
          y: gridUnits(0),
          width: gridUnits(1),
          depth: gridUnits(4),
        }), // Left column
        createTestBin({
          id: binId('block2'),
          x: gridUnits(2),
          y: gridUnits(0),
          width: gridUnits(2),
          depth: gridUnits(4),
        }), // Right side
      ];
      layout.bins = [bin1, ...blockers];

      const result = validateRotation(bin1, layout);

      // Should fail as there's no space for the rotated 2x1 bin
      expect(result).toEqual({ valid: false, messageKey: 'toast.rotateBlocked.collision' });
    });
  });

  describe('bins on different layers', () => {
    it('ignores collision with bins on other layers', () => {
      const layout = createTestLayout({
        layers: [
          { id: layerId('layer1'), name: 'Layer 1', height: heightUnits(3) },
          { id: layerId('layer2'), name: 'Layer 2', height: heightUnits(3) },
        ],
      });
      // 2x3 bin at (0,0) on layer 1
      const bin1 = createTestBin({
        id: binId('bin1'),
        x: gridUnits(0),
        y: gridUnits(0),
        width: gridUnits(2),
        depth: gridUnits(3),
        layerId: layerId('layer1'),
      });
      // 1x1 bin at column 2 on layer 2 - no collision since different layers
      const bin2 = createTestBin({
        id: binId('bin2'),
        x: gridUnits(2),
        y: gridUnits(0),
        width: gridUnits(1),
        depth: gridUnits(1),
        layerId: layerId('layer2'),
      });
      layout.bins = [bin1, bin2];

      const result = validateRotation(bin1, layout);

      expect(result.valid).toBe(true);
    });
  });
});

// The reason reaches a toast as is, so it has to be a translation key, not text.
describe('validateRotationInPlace blocked reasons', () => {
  function expectBlockedKey(result: RotationResult): string {
    if (result.valid) throw new Error('Expected the rotation to be blocked');
    expect(en).toHaveProperty(result.messageKey);
    return result.messageKey;
  }

  it('names the drawer bounds when the turned bin would stick out', () => {
    const layout = createTestLayout({
      drawer: { width: gridUnits(2), depth: gridUnits(4), height: heightUnits(12) },
    });
    const bin = createTestBin({ width: gridUnits(1), depth: gridUnits(3) });
    layout.bins = [bin];

    expect(expectBlockedKey(validateRotationInPlace(bin, layout))).toBe(
      'toast.rotateBlocked.bounds'
    );
  });

  it('names the other bin when the turned bin would overlap it', () => {
    const layout = createTestLayout();
    const bin = createTestBin({ id: binId('turning'), width: gridUnits(2), depth: gridUnits(3) });
    const neighbour = createTestBin({
      id: binId('neighbour'),
      x: gridUnits(2),
      width: gridUnits(1),
      depth: gridUnits(1),
    });
    layout.bins = [bin, neighbour];

    expect(expectBlockedKey(validateRotationInPlace(bin, layout))).toBe(
      'toast.rotateBlocked.collision'
    );
  });

  it('names the clearance when the turned bin would rest on space a lower bin reserves', () => {
    const layout = createTestLayout({
      layers: [
        { id: layerId('layer1'), name: 'Layer 1', height: heightUnits(3) },
        { id: layerId('layer2'), name: 'Layer 2', height: heightUnits(3) },
      ],
    });
    const reserving = createTestBin({
      id: binId('reserving'),
      x: gridUnits(1),
      width: gridUnits(2),
      depth: gridUnits(3),
      clearanceHeight: heightUnits(2),
      layerId: layerId('layer1'),
    });
    const bin = createTestBin({
      id: binId('turning'),
      width: gridUnits(1),
      depth: gridUnits(3),
      layerId: layerId('layer2'),
    });
    layout.bins = [reserving, bin];

    expect(expectBlockedKey(validateRotationInPlace(bin, layout))).toBe(
      'toast.rotateBlocked.clearance'
    );
  });
});

describe('validateRotationInPlace linked-design excess rise', () => {
  afterEach(() => {
    registerLinkedExcessResolver(null);
  });

  it("charges the rotated bin's linked excess against bins above", () => {
    registerLinkedExcessResolver((b) => (b.linkedDesignId === 'lidded' ? 2 : 0));
    const layout = createTestLayout({
      layers: [
        { id: layerId('layer1'), name: 'Layer 1', height: heightUnits(3) },
        { id: layerId('layer2'), name: 'Layer 2', height: heightUnits(6) },
      ],
    });
    const bin = createTestBin({
      x: gridUnits(0),
      y: gridUnits(0),
      width: gridUnits(2),
      depth: gridUnits(3),
      linkedDesignId: designId('lidded'),
    });
    // Overlaps only the ROTATED footprint, one layer up; lifting it onto the
    // rotated bin passes the 12u drawer only when its linked excess is
    // charged (3 + 2 + 8).
    const upper = createTestBin({
      id: binId('upper'),
      layerId: layerId('layer2'),
      x: gridUnits(2),
      y: gridUnits(0),
      width: gridUnits(1),
      depth: gridUnits(1),
      height: heightUnits(8),
    });
    layout.bins = [bin, upper];

    expect(validateRotationInPlace(bin, layout).valid).toBe(false);

    registerLinkedExcessResolver(null);
    expect(validateRotationInPlace(bin, layout).valid).toBe(true);
  });
});

describe('quarterTurnUpdates', () => {
  const DESIGN = designId('d1');

  it('only swaps an unlinked bin, which looks the same either way round', () => {
    const bin = createTestBin({ width: gridUnits(1), depth: gridUnits(2) });
    expect(quarterTurnUpdates(bin)).toEqual({ width: gridUnits(2), depth: gridUnits(1) });
  });

  it('only swaps half of a pair and a half-unit footprint', () => {
    const tall = { width: gridUnits(1), depth: gridUnits(2), linkedDesignId: DESIGN };
    expect(quarterTurnUpdates({ ...tall, pairId: 'p1' })).not.toHaveProperty('halfTurned');
    expect(quarterTurnUpdates({ ...tall, width: gridUnits(1.5) })).not.toHaveProperty('halfTurned');
  });
});

describe('planBinTurn', () => {
  afterEach(() => {
    registerLinkedSlantResolver(null);
  });

  const DESIGN = designId('d1');
  const linked = (overrides: Parameters<typeof createTestBin>[0] = {}) =>
    createTestBin({ linkedDesignId: DESIGN, ...overrides });

  it('takes the quarter turn when there is room for it', () => {
    const layout = createTestLayout();
    const bin = linked({ width: gridUnits(1), depth: gridUnits(2) });
    layout.bins = [bin];
    expect(planBinTurn(bin, layout, true)).toEqual({
      valid: true,
      updates: { width: gridUnits(2), depth: gridUnits(1), halfTurned: true },
    });
  });

  it('half turns a square linked bin where it stands', () => {
    const layout = createTestLayout();
    const bin = linked({ width: gridUnits(2), depth: gridUnits(2) });
    layout.bins = [bin];
    expect(planBinTurn(bin, layout, true)).toEqual({
      valid: true,
      updates: { halfTurned: true },
      halfTurnedInPlace: true,
    });
    expect(planBinTurn({ ...bin, halfTurned: true }, layout, true)).toMatchObject({
      updates: { halfTurned: false },
    });
  });

  it('half turns a linked bin with no room for a quarter turn, without moving it', () => {
    const layout = createTestLayout();
    const bin = linked({ width: gridUnits(1), depth: layout.drawer.depth });
    layout.bins = [bin];
    expect(
      planBinTurn(bin, { ...layout, drawer: { ...layout.drawer, width: gridUnits(1) } }, true)
    ).toEqual({ valid: true, updates: { halfTurned: true }, halfTurnedInPlace: true });
  });

  it('keeps searching nearby for an unlinked bin, which a half turn would not change', () => {
    const layout = createTestLayout();
    const bin = createTestBin({
      x: gridUnits(0),
      y: gridUnits(0),
      width: gridUnits(1),
      depth: gridUnits(2),
    });
    const blocker = createTestBin({
      id: binId('blocker'),
      x: gridUnits(1),
      y: gridUnits(0),
      width: gridUnits(1),
      depth: gridUnits(1),
    });
    layout.bins = [bin, blocker];
    const plan = planBinTurn(bin, layout, true);
    expect(plan).toMatchObject({
      valid: true,
      updates: { width: gridUnits(2), depth: gridUnits(1) },
    });
    expect(plan).not.toHaveProperty('halfTurnedInPlace');
    expect(plan.valid && plan.movedTo).toBeTruthy();
  });

  it('skips placement checks in the stash', () => {
    const layout = createTestLayout();
    const bin = linked({ width: gridUnits(1), depth: gridUnits(99) });
    expect(planBinTurn(bin, layout, false)).toMatchObject({
      valid: true,
      updates: { width: gridUnits(99), depth: gridUnits(1), halfTurned: true },
    });
  });

  it("refuses a half turn that would swing a leaning design's end support out of the drawer", () => {
    registerLinkedSlantResolver(() => ({
      config: { angleDeg: 40, side: 'back', endSupport: true },
    }));
    const layout = createTestLayout();
    const bin = linked({
      y: gridUnits(0),
      width: gridUnits(2),
      depth: gridUnits(2),
      height: heightUnits(6),
    });
    layout.bins = [bin];
    expect(planBinTurn(bin, layout, true)).toEqual({
      valid: false,
      messageKey: 'toast.rotateBlocked.default',
    });
  });

  it('checks a quarter turn with the half turn it would bring', () => {
    // Facing front next, past the drawer edge: the old flag reads as facing back.
    registerLinkedSlantResolver(() => ({
      width: 2,
      depth: 1,
      config: { angleDeg: 40, side: 'back', endSupport: true },
    }));
    const layout = createTestLayout();
    const bin = linked({
      x: gridUnits(2),
      y: gridUnits(0),
      width: gridUnits(1),
      depth: gridUnits(2),
      height: heightUnits(6),
    });
    layout.bins = [bin];
    expect(planBinTurn(bin, layout, true)).toEqual({
      valid: true,
      updates: { halfTurned: true },
      halfTurnedInPlace: true,
    });
  });

  it('leaves a half-unit footprint with its old choices', () => {
    const layout = createTestLayout();
    const bin = linked({ width: gridUnits(1.5), depth: gridUnits(1.5) });
    layout.bins = [bin];
    expect(planBinTurn(bin, layout, true)).toEqual({
      valid: true,
      updates: { width: gridUnits(1.5), depth: gridUnits(1.5) },
    });
  });
});

describe('freeTurnUpdates', () => {
  const L = {
    cols: 4,
    rows: 4,
    cells: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0] as (0 | 1)[],
  };
  const cases = [
    { name: 'a plain rectangle', bin: { width: gridUnits(3), depth: gridUnits(1) } },
    { name: 'a plain square', bin: { width: gridUnits(2), depth: gridUnits(2) } },
    {
      name: 'a square linked design',
      bin: { width: gridUnits(2), depth: gridUnits(2), linkedDesignId: designId('d') },
    },
    {
      name: 'a tall linked design',
      bin: { width: gridUnits(1), depth: gridUnits(3), linkedDesignId: designId('d') },
    },
    {
      name: 'a half-turned square shape',
      bin: { width: gridUnits(2), depth: gridUnits(2), cellMask: L, halfTurned: true },
    },
  ];

  it.each(cases)('gives $name the turn that Rotate gives it with no room check', ({ bin }) => {
    const placed = createTestBin(bin);
    const plan = planBinTurn(placed, createTestLayout(), false);
    if (!plan.valid) throw new Error('Expected a valid turn');
    expect(freeTurnUpdates(placed)).toEqual(plan.updates);
  });
});
