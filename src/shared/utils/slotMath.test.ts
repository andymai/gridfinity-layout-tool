import { describe, it, expect } from 'vitest';
import type { BinParams, SlotConfig } from '@/shared/types/bin';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import {
  calculateSlotPositions,
  dividerInterior,
  calculateDividerHeight,
  calculateDividerLength,
  calculateShortDividerLengths,
  calculateShortDividerSpans,
  getEffectiveSlotDimensions,
  getDividerLockPlan,
  getReceptacleDepth,
  lapNotchWidth,
  maxPieceFit,
  resolveCompartmentDividerHeight,
  resolvePieceFit,
  resolveCrossDividerMode,
  resolvePartialStyle,
  slottedHasDividers,
  slottedWalls,
  calculateLapPartialSegments,
  calculateLapSnapPositions,
  MIN_COMPARTMENT_DIVIDER_HEIGHT,
  MIN_DIVIDER_FOR_RECEPTACLES,
  MIN_DIVIDER_FOR_SNAP,
  RECEPTACLE_DEPTH_RATIO,
  DIVIDER_FLOOR_GROOVE_DEPTH,
  resolveBinFloorMm,
} from './slotMath';

describe('calculateSlotPositions', () => {
  it('returns empty for zero pitch', () => {
    expect(calculateSlotPositions(80, 0)).toEqual([]);
  });

  it('returns empty for negative pitch', () => {
    expect(calculateSlotPositions(80, -10)).toEqual([]);
  });

  it('returns empty for zero inner dimension', () => {
    expect(calculateSlotPositions(0, 20)).toEqual([]);
  });

  it('returns empty when effective dimension is negative due to edge inset', () => {
    expect(calculateSlotPositions(10, 5, 6)).toEqual([]);
  });

  it('returns empty when dimension is too small for 2 compartments', () => {
    // 80mm / 80mm = 1 compartment → fewer than 2 → no dividers
    expect(calculateSlotPositions(80, 80)).toEqual([]);
  });

  it('returns 1 divider for 2 compartments', () => {
    // 80mm / 40mm = 2 compartments → 1 divider at center
    const positions = calculateSlotPositions(80, 40);
    expect(positions).toHaveLength(1);
    expect(positions[0]).toBeCloseTo(0);
  });

  it('returns 2 dividers for 3 compartments', () => {
    // 90mm / 30mm = 3 compartments → 2 dividers
    const positions = calculateSlotPositions(90, 30);
    expect(positions).toHaveLength(2);
    expect(positions[0]).toBeCloseTo(-15);
    expect(positions[1]).toBeCloseTo(15);
  });

  it('uses Math.round for compartment count', () => {
    // 80mm / 30mm = 2.67 → rounds to 3 compartments → 2 dividers
    const positions = calculateSlotPositions(80, 30);
    expect(positions).toHaveLength(2);
  });

  it('positions are symmetric around zero', () => {
    const positions = calculateSlotPositions(100, 25);
    // 100/25 = 4 compartments → 3 dividers
    expect(positions).toHaveLength(3);
    expect(positions[0]).toBeCloseTo(-positions[2]);
    expect(positions[1]).toBeCloseTo(0);
  });

  it('accounts for edge inset', () => {
    // 80mm inner, 5mm inset each side → 70mm effective → 70/35 = 2 compartments
    const positions = calculateSlotPositions(80, 35, 5);
    expect(positions).toHaveLength(1);
    expect(positions[0]).toBeCloseTo(0);
  });
});

describe('calculateDividerHeight', () => {
  it('returns wallHeight when auto and no lip', () => {
    expect(calculateDividerHeight({ height: 'auto' }, 30, false)).toBe(30);
  });

  it('subtracts lip taper when auto and has lip', () => {
    const result = calculateDividerHeight({ height: 'auto' }, 30, true);
    // LIP_SMALL_TAPER is 0.7mm
    expect(result).toBeCloseTo(29.3);
  });

  it('returns explicit height regardless of lip', () => {
    expect(calculateDividerHeight({ height: 15 }, 30, true)).toBe(15);
    expect(calculateDividerHeight({ height: 15 }, 30, false)).toBe(15);
  });
});

describe('resolveCompartmentDividerHeight', () => {
  it('returns full interior height when undefined (default)', () => {
    expect(resolveCompartmentDividerHeight(undefined, 30, false)).toBe(30);
  });

  it("returns full interior height when 'auto'", () => {
    expect(resolveCompartmentDividerHeight('auto', 30, false)).toBe(30);
  });

  it('passes through an in-range numeric height', () => {
    expect(resolveCompartmentDividerHeight(12, 30, false)).toBe(12);
  });

  it('clamps below the minimum up to MIN_COMPARTMENT_DIVIDER_HEIGHT', () => {
    expect(resolveCompartmentDividerHeight(0.5, 30, false)).toBe(MIN_COMPARTMENT_DIVIDER_HEIGHT);
    expect(resolveCompartmentDividerHeight(-5, 30, false)).toBe(MIN_COMPARTMENT_DIVIDER_HEIGHT);
  });

  it('clamps above the interior height down to the interior height', () => {
    expect(resolveCompartmentDividerHeight(100, 30, false)).toBe(30);
  });

  it('never exceeds interior height even when min would push past it', () => {
    // Degenerate tiny bin: interior height below the printable minimum.
    expect(resolveCompartmentDividerHeight(5, 1, false)).toBe(1);
  });

  it('keeps auto at the interior height with a stacking lip', () => {
    expect(resolveCompartmentDividerHeight(undefined, 15.55, true)).toBe(15.55);
    expect(resolveCompartmentDividerHeight('auto', 15.55, true)).toBe(15.55);
  });

  it('lets a typed height reach the wall top with a stacking lip, and no further', () => {
    expect(resolveCompartmentDividerHeight(15.7, 15.55, true)).toBe(15.7);
    expect(resolveCompartmentDividerHeight(100, 15.55, true)).toBeCloseTo(16.25, 9);
  });
});

describe('calculateDividerLength', () => {
  it('leaves a play of half a slot depth in a deep slot', () => {
    expect(calculateDividerLength(80, 1.0, 0.1)).toBeCloseTo(81.5);
  });

  it('leaves a play of 0.3mm in a shallow slot, whatever the fit tolerance', () => {
    expect(calculateDividerLength(80, 0.5, 0.5)).toBeCloseTo(80.7);
  });

  it('keeps a tab of 0.3mm in a slot too shallow for the play', () => {
    expect(calculateDividerLength(80, 0.3, 0.5)).toBeCloseTo(80.6);
  });

  it('is never shorter than the fit tolerance alone allows', () => {
    expect(calculateDividerLength(80, 1.5, 0)).toBeCloseTo(82.4);
    expect(calculateDividerLength(80, 1.3, 0)).toBeCloseTo(82);
  });

  it.each([
    { wall: 0.8, depth: 0.5, length: 124.6, play: 0.3 },
    { wall: 1.2, depth: 0.6, length: 124.0, play: 0.3 },
    { wall: 1.6, depth: 0.8, length: 123.5, play: 0.4 },
    { wall: 1.8, depth: 0.9, length: 123.25, play: 0.45 },
    { wall: 2.0, depth: 1.0, length: 123.0, play: 0.5 },
    { wall: 2.4, depth: 1.2, length: 122.5, play: 0.6 },
    { wall: 2.6, depth: 1.3, length: 122.25, play: 0.65 },
  ])('holds both ends in their slots in a $wall mm wall', ({ wall, depth, length, play }) => {
    const { innerW } = dividerInterior({ ...DEFAULT_BIN_PARAMS, width: 3, wallThickness: wall });
    const { slotDepth } = getEffectiveSlotDimensions(wall, 1.6, 0.25);
    expect(slotDepth).toBeCloseTo(depth, 9);
    const piece = calculateDividerLength(innerW, slotDepth, 0.25);
    expect(piece).toBeCloseTo(length, 9);
    const measuredPlay = innerW + 2 * slotDepth - piece;
    expect(measuredPlay).toBeCloseTo(play, 9);
    expect(measuredPlay).toBeGreaterThanOrEqual(0.3 - 1e-9);
    const smallestGrip = piece - innerW - slotDepth;
    expect(smallestGrip).toBeGreaterThanOrEqual(0.2 - 1e-9);
  });
});

describe('getEffectiveSlotDimensions', () => {
  it('slot width equals thickness + 2 * clearance', () => {
    const { slotWidth } = getEffectiveSlotDimensions(0.95, 1.2, 0.1);
    expect(slotWidth).toBeCloseTo(1.4);
  });

  it('slot depth is 50% of wall thickness', () => {
    const { slotDepth } = getEffectiveSlotDimensions(2.0, 1.2, 0.1);
    expect(slotDepth).toBe(1.0);
  });

  it('clamps slot depth to 80% of wall thickness for thin walls', () => {
    const { slotDepth } = getEffectiveSlotDimensions(0.6, 1.2, 0.1);
    // 0.6 * 0.5 = 0.3 → raw clamped to 0.5, then capped at 0.6 * 0.8 = 0.48
    expect(slotDepth).toBeCloseTo(0.48);
  });

  it('clamps slot depth to minimum 0.5mm for adequate walls', () => {
    const { slotDepth } = getEffectiveSlotDimensions(1.0, 1.2, 0.1);
    // 1.0 * 0.5 = 0.5 → clamped to 0.5, within 80% cap (0.8)
    expect(slotDepth).toBe(0.5);
  });

  it('clamps slot depth to maximum 1.5mm', () => {
    const { slotDepth } = getEffectiveSlotDimensions(4.0, 1.2, 0.1);
    // 4.0 * 0.5 = 2.0 → clamped to 1.5
    expect(slotDepth).toBe(1.5);
  });

  it('standard wall thickness 0.95mm respects 80% cap', () => {
    const { slotDepth } = getEffectiveSlotDimensions(0.95, 1.2, 0.1);
    // 0.95 * 0.5 = 0.475 → raw clamped to 0.5, then capped at 0.95 * 0.8 = 0.76
    // 0.5 < 0.76, so result is 0.5
    expect(slotDepth).toBe(0.5);
  });

  it('never exceeds wall thickness (prevents cutting through wall)', () => {
    // wallThickness = 0.4mm: raw = max(0.5, 0.2) = 0.5, cap = 0.4 * 0.8 = 0.32
    const { slotDepth } = getEffectiveSlotDimensions(0.4, 1.2, 0.1);
    expect(slotDepth).toBeCloseTo(0.32, 10);
    expect(slotDepth).toBeLessThan(0.4);
  });
});

describe('getDividerLockPlan', () => {
  it('captures the standard divider below a narrower printable throat', () => {
    const lock = getDividerLockPlan(1.6, 0.25);
    expect(lock.pocketWidth).toBeCloseTo(2.1, 10);
    expect(lock.throatWidth).toBeCloseTo(1.3, 10);
    expect(lock.throatWidth).toBeLessThan(1.6);
    expect(lock.headHeight).toBeGreaterThan(lock.throatHeight);
  });

  it('relieves the tab neck clear of the throat so it re-closes over the head', () => {
    const lock = getDividerLockPlan(1.6, 0.25);
    // Neck narrower than the throat (throat clears it, never plowed) and the
    // full-thickness head wider than the throat (the shoulder that retains it).
    expect(lock.neckWidth).toBeLessThan(lock.throatWidth);
    expect(lock.throatWidth).toBeLessThan(1.6);
  });

  it('keeps a usable throat and neck on thin custom dividers', () => {
    const lock = getDividerLockPlan(1, 0.2);
    expect(lock.throatWidth).toBeGreaterThanOrEqual(0.8);
    expect(lock.throatWidth).toBeLessThan(1);
    expect(lock.neckWidth).toBeGreaterThanOrEqual(0.6);
    expect(lock.neckWidth).toBeLessThan(lock.throatWidth);
  });
});

describe('getReceptacleDepth', () => {
  it('scales with divider thickness and leaves a 40% web', () => {
    expect(getReceptacleDepth(1.6)).toBeCloseTo(0.48, 10);
    expect(1.6 - 2 * getReceptacleDepth(1.6)).toBeCloseTo(
      1.6 * (1 - 2 * RECEPTACLE_DEPTH_RATIO),
      10
    );
  });
});

describe('calculateShortDividerSpans', () => {
  it('returns null spans with no long dividers', () => {
    expect(calculateShortDividerSpans([], 80, 1.6)).toEqual({ interior: null, edge: null });
  });

  it('returns only an edge span with a single long divider', () => {
    const spans = calculateShortDividerSpans([0], 80, 1.6);
    expect(spans.interior).toBeNull();
    // wall face at -40 to divider face at -0.8
    expect(spans.edge).toBeCloseTo(39.2, 10);
  });

  it('computes interior and edge spans for evenly spaced dividers', () => {
    // 80mm at 20mm spacing → dividers at -20, 0, +20
    const spans = calculateShortDividerSpans([-20, 0, 20], 80, 1.6);
    expect(spans.interior).toBeCloseTo(18.4, 10);
    expect(spans.edge).toBeCloseTo(19.2, 10);
  });

  it('sorts unordered positions before measuring', () => {
    const spans = calculateShortDividerSpans([20, -20, 0], 80, 1.6);
    expect(spans.interior).toBeCloseTo(18.4, 10);
    expect(spans.edge).toBeCloseTo(19.2, 10);
  });

  it('uses the minimum gap for non-uniform positions', () => {
    // Gaps of 15 and 25 → the piece must fit the 15mm compartment
    const spans = calculateShortDividerSpans([-20, -5, 20], 80, 1.6);
    expect(spans.interior).toBeCloseTo(15 - 1.6, 10);
  });
});

describe('calculateShortDividerLengths', () => {
  it('adds receptacle tabs on interior ends and symmetric min-tabs on edge pieces', () => {
    // receptacle depth 0.48, clearance 0.25 → tab clamps to 0.3 minimum;
    // wall slot depth 1.0 → wall tab = 0.45, but edge pieces use
    // min(wallTab, receptacleTab) on BOTH ends so they fit either way round
    const lengths = calculateShortDividerLengths({ interior: 18.4, edge: 19.2 }, 1.0, 0.48, 0.25);
    expect(lengths.interior).toBeCloseTo(18.4 + 0.6, 10);
    expect(lengths.edge).toBeCloseTo(19.2 + 0.6, 10);
  });

  it('keeps the edge piece at the short wall tab when the receptacle is the deeper one', () => {
    const lengths = calculateShortDividerLengths({ interior: 18.4, edge: 19.2 }, 0.6, 1.2, 0.25);
    expect(lengths.interior).toBeCloseTo(18.4 + 1.3, 10);
    expect(lengths.edge).toBeCloseTo(19.2 + 0.6, 10);
  });

  it('passes through null spans', () => {
    const lengths = calculateShortDividerLengths({ interior: null, edge: null }, 1.0, 0.48, 0.25);
    expect(lengths).toEqual({ interior: null, edge: null });
  });
});

describe('resolveCrossDividerMode', () => {
  const bothConfig = (overrides: Partial<SlotConfig> = {}): SlotConfig => ({
    x: { enabled: true, pitch: 20 },
    y: { enabled: true, pitch: 20 },
    width: 2.0,
    depth: 1.0,
    ...overrides,
  });

  it('defaults to lap with longAxis y when fields are absent', () => {
    expect(resolveCrossDividerMode(bothConfig(), 1.6)).toEqual({ style: 'lap', longAxis: 'y' });
  });

  it('honors insert when the divider is thick enough', () => {
    expect(
      resolveCrossDividerMode(bothConfig({ crossStyle: 'insert', longAxis: 'x' }), 1.6)
    ).toEqual({ style: 'insert', longAxis: 'x' });
  });

  it('degrades insert to lap below the receptacle thickness floor', () => {
    expect(
      resolveCrossDividerMode(
        bothConfig({ crossStyle: 'insert' }),
        MIN_DIVIDER_FOR_RECEPTACLES - 0.1
      )
    ).toEqual({ style: 'lap', longAxis: 'y' });
  });

  it('ignores insert when only one axis is enabled', () => {
    const single = bothConfig({ crossStyle: 'insert', y: { enabled: false, pitch: 20 } });
    expect(resolveCrossDividerMode(single, 1.6).style).toBe('lap');
  });

  it('clamps corrupted persisted values to safe defaults', () => {
    const corrupted = bothConfig({
      crossStyle: 'diagonal' as never,
      longAxis: 'z' as never,
    });
    expect(resolveCrossDividerMode(corrupted, 1.6)).toEqual({ style: 'lap', longAxis: 'y' });
  });
});

describe('resolvePartialStyle', () => {
  const bothConfig = (overrides: Partial<SlotConfig> = {}): SlotConfig => ({
    x: { enabled: true, pitch: 20 },
    y: { enabled: true, pitch: 20 },
    width: 2.0,
    depth: 1.0,
    ...overrides,
  });

  it('defaults to full when the field is absent', () => {
    expect(resolvePartialStyle(bothConfig(), 1.6)).toBe('full');
  });

  it('honors lengthSet in lap mode', () => {
    expect(resolvePartialStyle(bothConfig({ partialStyle: 'lengthSet' }), 1.6)).toBe('lengthSet');
  });

  it('forces full when only one axis is enabled', () => {
    const single = bothConfig({ partialStyle: 'lengthSet', y: { enabled: false, pitch: 20 } });
    expect(resolvePartialStyle(single, 1.6)).toBe('full');
  });

  it('forces full in insert mode (spanning pieces cannot cross continuous long dividers)', () => {
    const insert = bothConfig({ partialStyle: 'lengthSet', crossStyle: 'insert' });
    expect(resolvePartialStyle(insert, 1.6)).toBe('full');
  });

  it('still applies when insert degrades to lap below the receptacle floor', () => {
    const insert = bothConfig({ partialStyle: 'lengthSet', crossStyle: 'insert' });
    expect(resolvePartialStyle(insert, MIN_DIVIDER_FOR_RECEPTACLES - 0.1)).toBe('lengthSet');
  });

  it('degrades snappable to full below the snap thickness floor', () => {
    const snap = bothConfig({ partialStyle: 'snappable' });
    expect(resolvePartialStyle(snap, MIN_DIVIDER_FOR_SNAP - 0.1)).toBe('full');
    expect(resolvePartialStyle(snap, MIN_DIVIDER_FOR_SNAP)).toBe('snappable');
  });

  it('clamps an unknown persisted partialStyle to full', () => {
    const corrupted = bothConfig({ partialStyle: 'diagonal' as never });
    expect(resolvePartialStyle(corrupted, 1.6)).toBe('full');
  });
});

describe('calculateLapSnapPositions', () => {
  it('places the whole score just outboard of each crossing notch', () => {
    // offset = slotWidth/2 (1.05) + SNAP_SCORE_WIDTH/2 (0.3) = 1.35
    expect(calculateLapSnapPositions([-20, 0, 20], 2.1)).toEqual([-18.65, 1.35, 21.35]);
  });

  it('sorts crossings before offsetting', () => {
    // offset = 2/2 (1) + 0.3 = 1.3
    expect(calculateLapSnapPositions([20, -20, 0], 2)).toEqual([-18.7, 1.3, 21.3]);
  });
});

describe('calculateLapPartialSegments', () => {
  // innerDim 80 at 20mm pitch → crossings [-20, 0, 20] (3 dividers, 4 compartments)
  const crossings = calculateSlotPositions(80, 20);

  it('emits the full piece plus wall-anchored and interior spans', () => {
    const { segments, dropped } = calculateLapPartialSegments(crossings, 80, 1.6, 1.0, 0.25);
    expect(segments.map((s) => s.labelSuffix)).toEqual(['', '1u', '2u', '3u', '1u-mid', '2u-mid']);
    expect(dropped).toBe(0);
  });

  it('spans the full interior wall-to-wall for the full piece', () => {
    const { segments } = calculateLapPartialSegments(crossings, 80, 1.6, 1.0, 0.25);
    expect(segments[0].length).toBeCloseTo(81.5, 5);
    expect(segments[0].notchOffsets).toEqual([-20, 0, 20]);
  });

  it('notches interior crossings only, abutting the terminal divider', () => {
    const { segments } = calculateLapPartialSegments(crossings, 80, 1.6, 1.0, 0.25);
    const oneU = segments.find((s) => s.labelSuffix === '1u');
    const threeU = segments.find((s) => s.labelSuffix === '3u');
    // 1-compartment edge piece grips only the wall — no interior notches
    expect(oneU?.notchOffsets).toEqual([]);
    // 3-compartment edge piece crosses two interior dividers
    expect(threeU?.notchOffsets).toHaveLength(2);
  });

  it('sizes interior mid pieces face-to-face between two dividers', () => {
    const { segments } = calculateLapPartialSegments(crossings, 80, 1.6, 1.0, 0.25);
    const oneMid = segments.find((s) => s.labelSuffix === '1u-mid');
    // spacing 20 − thickness 1.6 = 18.4, no interior notch
    expect(oneMid?.length).toBeCloseTo(18.4, 5);
    expect(oneMid?.notchOffsets).toEqual([]);
  });

  it('marks the part of each piece that stands in the cavity, between its seats', () => {
    const { segments } = calculateLapPartialSegments(crossings, 80, 1.6, 1.0, 0.25);
    const by = (suffix: string) => segments.find((s) => s.labelSuffix === suffix);
    expect(by('')?.exposed.from).toBeCloseTo(-40, 5);
    expect(by('')?.exposed.to).toBeCloseTo(40, 5);
    // Edge piece: a wall tab on the left only.
    const oneU = by('1u');
    expect(oneU?.exposed.from).toBeCloseTo(-(oneU?.length ?? 0) / 2 + 0.75, 5);
    expect(oneU?.exposed.to).toBeCloseTo((oneU?.length ?? 0) / 2, 5);
    // Mid piece: abuts dividers at both ends, all of it stands.
    const mid = by('1u-mid');
    expect((mid?.exposed.to ?? 0) - (mid?.exposed.from ?? 0)).toBeCloseTo(mid?.length ?? 0, 5);
  });

  it('honors the per-axis cap and reports dropped survivors', () => {
    const { segments, dropped } = calculateLapPartialSegments(crossings, 80, 1.6, 1.0, 0.25, 3);
    expect(segments.map((s) => s.labelSuffix)).toEqual(['', '1u', '2u']);
    expect(dropped).toBe(3);
  });

  it('skips slivers below the minimum length', () => {
    // Tight 6mm pitch with a thick divider makes interior mids collapse
    const tight = calculateSlotPositions(24, 6);
    const { segments } = calculateLapPartialSegments(tight, 24, 4, 1.0, 0.25);
    for (const s of segments) expect(s.length).toBeGreaterThanOrEqual(2);
  });
});

describe('slottedHasDividers', () => {
  const cfg = (o: Partial<SlotConfig> = {}): SlotConfig => ({
    x: { enabled: false, pitch: 20 },
    y: { enabled: false, pitch: 20 },
    width: 2,
    depth: 1,
    ...o,
  });

  it('reflects x/y.enabled in even layout', () => {
    expect(slottedHasDividers(cfg())).toBe(false);
    expect(slottedHasDividers(cfg({ x: { enabled: true, pitch: 20 } }))).toBe(true);
  });

  it('uses the authored grid in custom layout, ignoring x/y.enabled', () => {
    // Both axes off, but a subdivided custom grid still has dividers.
    const custom = cfg({ layout: 'custom', customGrid: { cols: 2, rows: 1, cells: [0, 1] } });
    expect(slottedHasDividers(custom)).toBe(true);
    // A 1x1 grid has no walls.
    const single = cfg({ layout: 'custom', customGrid: { cols: 1, rows: 1, cells: [0] } });
    expect(slottedHasDividers(single)).toBe(false);
    // A multi-cell grid fully merged into one compartment also has no walls.
    const merged = cfg({ layout: 'custom', customGrid: { cols: 2, rows: 2, cells: [0, 0, 0, 0] } });
    expect(slottedHasDividers(merged)).toBe(false);
  });
});

describe('slottedWalls', () => {
  const cfg = (o: Partial<SlotConfig> = {}): SlotConfig => ({
    x: { enabled: true, pitch: 20 },
    y: { enabled: false, pitch: 20 },
    width: 2,
    depth: 1,
    ...o,
  });

  it('maps x→left/right and y→front/back in even layout', () => {
    expect(slottedWalls(cfg())).toEqual({ front: false, back: false, left: true, right: true });
  });

  it('treats every wall as slotted in custom layout with walls', () => {
    const custom = cfg({ layout: 'custom', customGrid: { cols: 2, rows: 2, cells: [0, 1, 2, 3] } });
    expect(slottedWalls(custom)).toEqual({ front: true, back: true, left: true, right: true });
  });

  it('reports all walls slot-free when a custom grid is fully merged', () => {
    const merged = cfg({ layout: 'custom', customGrid: { cols: 2, rows: 2, cells: [0, 0, 0, 0] } });
    expect(slottedWalls(merged)).toEqual({ front: false, back: false, left: false, right: false });
  });
});

describe('dividerInterior', () => {
  const base: BinParams = { ...DEFAULT_BIN_PARAMS, width: 3, depth: 2 };

  it('matches the nominal interior when there is no overhang', () => {
    const { innerW, innerD, offsetX, offsetY } = dividerInterior(base);
    expect(innerW).toBeCloseTo(3 * base.gridUnitMm - 0.5 - 2 * base.wallThickness, 5);
    expect(innerD).toBeCloseTo(2 * base.gridUnitMm - 0.5 - 2 * base.wallThickness, 5);
    expect(offsetX).toBe(0);
    expect(offsetY).toBe(0);
  });

  it('expands the interior by the per-side overhang so pieces reach the slots', () => {
    const nominal = dividerInterior(base);
    const expanded = dividerInterior({
      ...base,
      overhang: { enabled: true, left: 4, right: 6, front: 3, back: 0 },
    });
    expect(expanded.innerW).toBeCloseTo(nominal.innerW + 10, 5);
    expect(expanded.innerD).toBeCloseTo(nominal.innerD + 3, 5);
    expect(expanded.outerW).toBeCloseTo(nominal.outerW + 10, 5);
  });

  it('shifts the cavity center when opposite sides differ', () => {
    const { offsetX, offsetY } = dividerInterior({
      ...base,
      overhang: { enabled: true, left: 4, right: 6, front: 3, back: 0 },
    });
    expect(offsetX).toBeCloseTo(1, 5); // (6 - 4) / 2
    expect(offsetY).toBeCloseTo(-1.5, 5); // (0 - 3) / 2
  });

  it('ignores overhang when disabled', () => {
    const disabled = dividerInterior({
      ...base,
      overhang: { enabled: false, left: 4, right: 6, front: 3, back: 2 },
    });
    expect(disabled.innerW).toBeCloseTo(dividerInterior(base).innerW, 5);
  });

  it('suppresses overhang under a partial cell mask, as the body does', () => {
    const masked = dividerInterior({
      ...base,
      overhang: { enabled: true, left: 4, right: 6, front: 3, back: 2 },
      // Half-bin resolution: a 3x2 bin is a 6x4 mask. One empty cell is enough
      // to make it partial.
      cellMask: { cols: 6, rows: 4, cells: [...Array(23).fill(1), 0] as (0 | 1)[] },
    });
    expect(masked.innerW).toBeCloseTo(dividerInterior(base).innerW, 5);
    expect(masked.offsetX).toBe(0);
  });

  it('uses the Y pitch on a non-square grid', () => {
    const { innerD } = dividerInterior({ ...base, gridUnitMmY: 22 });
    expect(innerD).toBeCloseTo(2 * 22 - 0.5 - 2 * base.wallThickness, 5);
  });
});

describe('resolveBinFloorMm on a flat slotted bin', () => {
  const flat = (wallThickness: number, slotConfig: Partial<SlotConfig> = {}): BinParams => ({
    ...DEFAULT_BIN_PARAMS,
    style: 'slotted',
    wallThickness,
    base: { ...DEFAULT_BIN_PARAMS.base, style: 'flat' },
    slotConfig: { ...DEFAULT_BIN_PARAMS.slotConfig, ...slotConfig },
  });
  const off = { enabled: false, pitch: 20 };

  it('thickens the floor by the groove the slots cut into it', () => {
    expect(resolveBinFloorMm(flat(1.2))).toBeCloseTo(1.2 + DIVIDER_FLOOR_GROOVE_DEPTH, 9);
  });

  it('keeps a wall-thick floor when the wall is too thin for slots', () => {
    expect(resolveBinFloorMm(flat(0.4))).toBeCloseTo(0.4, 9);
  });

  it('keeps a wall-thick floor when no axis has slots', () => {
    expect(resolveBinFloorMm(flat(1.2, { x: off, y: off }))).toBeCloseTo(1.2, 9);
  });

  it('still grooves an authored layout with both axes off', () => {
    expect(resolveBinFloorMm(flat(1.2, { x: off, y: off, layout: 'custom' }))).toBeCloseTo(
      1.2 + DIVIDER_FLOOR_GROOVE_DEPTH,
      9
    );
  });
});

describe('piece fit', () => {
  it('reads an absent or unusable fit as 0, the piece the slot was cut for', () => {
    for (const pieceFit of [undefined, 0, -0.1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(resolvePieceFit({ thickness: 1.6, pieceFit })).toBe(0);
    }
  });

  it('keeps a fit inside the range', () => {
    expect(resolvePieceFit({ thickness: 1.6, pieceFit: 0.15 })).toBe(0.15);
  });

  it('caps the fit at the range, and where a seat would drop below 0.6mm', () => {
    expect(maxPieceFit(1.6)).toBe(0.3);
    expect(resolvePieceFit({ thickness: 1.6, pieceFit: 1 })).toBe(0.3);
    expect(maxPieceFit(0.8)).toBeCloseTo(0.1, 9);
    expect(resolvePieceFit({ thickness: 0.8, pieceFit: 0.3 })).toBeCloseTo(0.1, 9);
    expect(0.8 - 2 * maxPieceFit(0.8)).toBeCloseTo(0.6, 9);
  });

  it('opens a cross-lap notch to the slot width, plus the fit on each side', () => {
    const pieces = { thickness: 1.6, clearance: 0.25 };
    const { slotWidth } = getEffectiveSlotDimensions(1.2, pieces.thickness, pieces.clearance);
    expect(lapNotchWidth(pieces)).toBe(slotWidth);
    expect(lapNotchWidth({ ...pieces, pieceFit: 0 })).toBe(slotWidth);
    expect(lapNotchWidth({ ...pieces, pieceFit: 0.1 })).toBeCloseTo(slotWidth + 0.2, 9);
  });
});
