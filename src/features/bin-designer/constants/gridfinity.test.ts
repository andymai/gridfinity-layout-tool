import { describe, it, expect } from 'vitest';
import { CONSTRAINTS } from '@/core/constants';
import {
  DESIGNER_CONSTRAINTS,
  GRIDFINITY,
  fitsFootprint,
  fitsPatternSize,
  hasPatternSizeLimit,
  maxBinSide,
  minHeightUnits,
} from './gridfinity';
import { MAX_IMPORTED_MESH_HEIGHT_UNITS } from '@/shared/items/importedMesh/descriptor';
import { MASK_CELLS_PER_UNIT, MAX_MASK_DIMENSION } from '@/shared/utils/cellMask';

describe('minHeightUnits', () => {
  it('holds an ordinary bin to the usable-cavity minimum', () => {
    expect(minHeightUnits({ spacer: false, style: 'standard' })).toBe(
      DESIGNER_CONSTRAINTS.MIN_HEIGHT
    );
  });

  // A spacer is floorless, so the cavity rationale behind MIN_HEIGHT
  // doesn't bind — 1u is what shims a stack from an odd to an even height.
  it('lets a spacer go a unit lower', () => {
    expect(minHeightUnits({ spacer: true, style: 'standard' })).toBe(
      DESIGNER_CONSTRAINTS.MIN_SPACER_HEIGHT
    );
    expect(minHeightUnits({ spacer: true, style: 'standard' })).toBeLessThan(
      minHeightUnits({ spacer: false, style: 'standard' })
    );
  });

  // A spacer keeps its WALLS, so its body has to reach above the 5mm socket it
  // subtracts. 1u only clears that at the 7mm default: at a 3mm height unit a 1u
  // spacer asks for a -2mm wall, which OCCT extrudes downward into the foot.
  describe('spacer floor tracks the height unit', () => {
    const spacerFloor = (heightUnitMm: number): number =>
      minHeightUnits({ spacer: true, style: 'standard' }, heightUnitMm);

    it('leaves the default height unit at one unit', () => {
      expect(spacerFloor(7)).toBe(DESIGNER_CONSTRAINTS.MIN_SPACER_HEIGHT);
    });

    // The whole reachable range of the Physical Units control.
    it.each([3, 4, 5, 6, 7, 10, 20])('clears the socket at a %dmm height unit', (unit) => {
      const wallMm = spacerFloor(unit) * unit - GRIDFINITY.SOCKET_HEIGHT;
      expect(wallMm).toBeGreaterThanOrEqual(DESIGNER_CONSTRAINTS.MIN_BODY_WALL_MM);
    });

    it('raises the floor only where one unit is not enough', () => {
      expect(spacerFloor(3)).toBe(2);
      expect(spacerFloor(5)).toBe(2);
      expect(spacerFloor(6)).toBe(1);
    });

    it('falls back to the default unit rather than dividing by nonsense', () => {
      expect(spacerFloor(0)).toBe(DESIGNER_CONSTRAINTS.MIN_SPACER_HEIGHT);
      expect(spacerFloor(Number.NaN)).toBe(DESIGNER_CONSTRAINTS.MIN_SPACER_HEIGHT);
    });

    // A tray's height is PINNED to 1 by the store, not floored, so raising its
    // floor alongside the spacer's would make the validator reject every tray at
    // a height unit of 5mm or less. Its wall is 0, so it never subtracts a socket.
    it('leaves a tray on the flat relaxed floor', () => {
      expect(minHeightUnits({ spacer: false, tile: true, style: 'standard' }, 3)).toBe(
        DESIGNER_CONSTRAINTS.MIN_SPACER_HEIGHT
      );
    });
  });

  // `deriveDimensions` makes the spacer flag inert on a flat base (no socket to
  // shell through), so the relaxed floor has to track the EFFECTIVE spacer or a
  // flat+spacer payload would buy 1u while generating an ordinary bin.
  it('holds a flat base to the bin minimum even when the spacer flag is set', () => {
    expect(minHeightUnits({ spacer: true, style: 'flat' })).toBe(DESIGNER_CONSTRAINTS.MIN_HEIGHT);
  });

  // A tray's wall is pinned to 0 and its real height comes from
  // `assembledHeight`, so `height` is inert and only has to clear the
  // validators — it takes the same relaxed floor the spacer does.
  it('relaxes the floor for a base-only bin', () => {
    expect(minHeightUnits({ spacer: false, tile: true, style: 'standard' })).toBe(
      DESIGNER_CONSTRAINTS.MIN_SPACER_HEIGHT
    );
  });

  it('holds a socketless base to the bin minimum even when the tray flag is set', () => {
    expect(minHeightUnits({ spacer: false, tile: true, style: 'flat' })).toBe(
      DESIGNER_CONSTRAINTS.MIN_HEIGHT
    );
    expect(minHeightUnits({ spacer: false, tile: true, style: 'lid' })).toBe(
      DESIGNER_CONSTRAINTS.MIN_HEIGHT
    );
  });

  it('never returns a floor above the maximum height', () => {
    expect(minHeightUnits({ spacer: false, style: 'standard' })).toBeLessThan(
      DESIGNER_CONSTRAINTS.MAX_HEIGHT
    );
  });
});

// These are hand-computed literals rather than expressions, because reading
// `GRIDFINITY_SPEC` at module-init would capture an imported binding in a
// constants module under a chunk cycle. The arithmetic is asserted
// here instead, so raising MAX_HEIGHT without raising them fails CI rather
// than shipping a bin whose walls outrun the features it can carry.
describe('mm ceilings derived from the largest bin', () => {
  it('spans the tallest wall: the largest height unit plus extra wall height', () => {
    expect(DESIGNER_CONSTRAINTS.MAX_WALL_HEIGHT_MM).toBe(
      DESIGNER_CONSTRAINTS.MAX_HEIGHT * CONSTRAINTS.HEIGHT_UNIT_MM_MAX +
        DESIGNER_CONSTRAINTS.MAX_EXTRA_WALL_HEIGHT
    );
  });

  it.each(['MAX_LABEL_TAB_HEIGHT', 'MAX_TAPER_BAND'] as const)('lets %s reach its top', (key) => {
    expect(DESIGNER_CONSTRAINTS[key]).toBe(DESIGNER_CONSTRAINTS.MAX_WALL_HEIGHT_MM);
  });

  it('lets a divider cross the widest bin', () => {
    expect(DESIGNER_CONSTRAINTS.MAX_DIVIDER_OFFSET_MM).toBe(
      DESIGNER_CONSTRAINTS.MAX_DIMENSION * CONSTRAINTS.GRID_UNIT_MM_MAX
    );
  });

  it('lets a scoop rise to the top of the tallest bin at the standard height unit', () => {
    expect(DESIGNER_CONSTRAINTS.MAX_SCOOP_HEIGHT).toBe(
      DESIGNER_CONSTRAINTS.MAX_HEIGHT * GRIDFINITY.HEIGHT_UNIT
    );
  });
});

describe('imported STL height', () => {
  // The import dialog offers a claim up to the bin cap; a claim the imported
  // schema rejects loads as a placeholder and never syncs.
  it('allows any height a bin can have', () => {
    expect(MAX_IMPORTED_MESH_HEIGHT_UNITS).toBe(DESIGNER_CONSTRAINTS.MAX_HEIGHT);
  });
});

describe('custom shape size', () => {
  // The store refuses a mask past the cap without a word, so a bin wider than
  // the cap shows a shape editor that ignores every click.
  it('allows a mask for any footprint a custom shape can have', () => {
    expect(MAX_MASK_DIMENSION).toBe(
      DESIGNER_CONSTRAINTS.MAX_PATTERN_DIMENSION * MASK_CELLS_PER_UNIT
    );
  });
});

describe('bin size limits', () => {
  it('reaches the largest layout grid on a side, within a 32 × 32 footprint', () => {
    expect(DESIGNER_CONSTRAINTS.MAX_DIMENSION).toBe(50);
    expect(DESIGNER_CONSTRAINTS.MAX_DIMENSION).toBe(CONSTRAINTS.GRID_MAX);
    expect(DESIGNER_CONSTRAINTS.MAX_FOOTPRINT).toBe(1024);
    expect(DESIGNER_CONSTRAINTS.MAX_PATTERN_DIMENSION).toBe(16);
    expect(DESIGNER_CONSTRAINTS.MAX_HEIGHT).toBe(50);
    expect(MAX_MASK_DIMENSION).toBe(32);
  });

  it.each([
    [50, 20],
    [32, 32],
    [20, 50],
    [1, 50],
    [33, 31],
    [20.5, 49.5],
  ])('the side against %s stops at %s', (other, max) => {
    expect(maxBinSide(other)).toBe(max);
  });

  it('stops on a whole unit in whole-unit mode', () => {
    expect(maxBinSide(40)).toBe(25.5);
    expect(maxBinSide(40, DESIGNER_CONSTRAINTS.MAX_DIMENSION, 1)).toBe(25);
  });

  it('stops at the pattern cap', () => {
    expect(maxBinSide(2, DESIGNER_CONSTRAINTS.MAX_PATTERN_DIMENSION)).toBe(16);
  });

  it.each([
    [50, 20, true],
    [32, 32, true],
    [1, 50, true],
    [50, 20.5, false],
    [33, 32, false],
  ])('%s × %s fits the footprint: %s', (width, depth, fits) => {
    expect(fitsFootprint(width, depth)).toBe(fits);
  });

  it('holds a pattern or a mask to 16 units a side', () => {
    expect(hasPatternSizeLimit({ wallPattern: { enabled: true } })).toBe(true);
    expect(hasPatternSizeLimit({ floorPattern: { enabled: true } })).toBe(true);
    expect(hasPatternSizeLimit({ cellMask: { cols: 2, rows: 2, cells: [1, 1, 1, 1] } })).toBe(true);
    expect(
      hasPatternSizeLimit({ wallPattern: { enabled: false }, floorPattern: { enabled: false } })
    ).toBe(false);
    expect(fitsPatternSize(16, 16)).toBe(true);
    expect(fitsPatternSize(16.5, 2)).toBe(false);
  });
});
