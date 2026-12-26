import { describe, expect, it } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { gridUnits, mm } from '@/core/types';
import type { DrawerOutline, StoredBaseplateParams } from '@/core/types';
import { drawerFrameShiftLimits } from '@/shared/utils/outlineFrame';
import { prepareBaseplateChanges } from './baseplateChanges';
import type { DrawerShiftContext, LowProfileContext } from './baseplateChanges';

const stored: StoredBaseplateParams = { ...DEFAULT_BASEPLATE_PARAMS, paddingLeft: mm(2) };
const run = (set: { path: string; value: unknown }[]) =>
  prepareBaseplateChanges(stored, { summary: 'Change the plate', set });

describe('prepareBaseplateChanges', () => {
  it('refuses a clearance that leaves the magnet hole as it is', () => {
    const clearance = { path: 'magnetClearance', value: 0.3 };
    expect(run([clearance])).toMatchObject({ kind: 'refused', data: { path: 'magnetClearance' } });
    expect(run([clearance, { path: 'magnetDiameter', value: 6.3 }])).toMatchObject({
      kind: 'preview',
      params: { magnetDiameter: 6.3, magnetClearance: 0.3 },
    });
  });

  it('sets each path on the settings as they are, and lists what moves', () => {
    const prepared = run([
      { path: 'paddingLeft', value: 5 },
      { path: 'magnetHoles', value: true },
      { path: 'screwHoles', value: { enabled: true, diameter: 3.4, headStyle: 'countersink' } },
      { path: 'screwHoles.diameter', value: 4 },
    ]);
    expect(prepared.kind).toBe('preview');
    if (prepared.kind !== 'preview') return;
    expect(prepared.params).toMatchObject({
      paddingLeft: 5,
      magnetHoles: true,
      screwHoles: { enabled: true, diameter: 4, headStyle: 'countersink' },
    });
    expect(prepared.changes).toEqual([
      { path: 'paddingLeft', from: 2, to: 5 },
      { path: 'magnetHoles', from: false, to: true },
      {
        path: 'screwHoles',
        from: undefined,
        to: { enabled: true, diameter: 4, headStyle: 'countersink' },
      },
      { path: 'screwHoles.diameter', from: undefined, to: 4 },
    ]);
    expect(stored.paddingLeft).toBe(2);
  });

  it('removes an optional setting with null', () => {
    const prepared = prepareBaseplateChanges(
      { ...DEFAULT_BASEPLATE_PARAMS, cornerRadius: mm(8) },
      { summary: 'Square corners', set: [{ path: 'cornerRadius', value: null }] }
    );
    expect(prepared.kind === 'preview' && prepared.params.cornerRadius).toBeUndefined();
  });

  it('refuses a setting that the plate does not have, such as the drawer size', () => {
    expect(run([{ path: 'drawer.width', value: 10 }])).toEqual({
      kind: 'refused',
      data: {
        outcome: 'refused',
        path: 'drawer.width',
        reason: 'drawer is not a baseplate setting.',
      },
    });
  });

  it('refuses a value that the layout command would refuse', () => {
    const prepared = run([{ path: 'paddingLeft', value: 500 }]);
    expect(prepared).toMatchObject({
      kind: 'refused',
      data: { outcome: 'refused', path: 'paddingLeft' },
    });
  });

  it('refuses a value that the app would quietly change', () => {
    const prepared = run([{ path: 'paddingAnchor', value: 'middle' }]);
    expect(prepared.kind).toBe('refused');
  });

  it('refuses an index past the end of a list, before it builds anything', () => {
    const split = prepareBaseplateChanges(
      { ...stored, splitOverride: { cols: [gridUnits(2), gridUnits(2)], rows: [gridUnits(3)] } },
      {
        summary: 'Split',
        set: [{ path: 'splitOverride.cols.4294967294', value: 1 }],
      }
    );
    expect(split).toMatchObject({
      kind: 'refused',
      data: { path: 'splitOverride.cols.4294967294' },
    });
  });

  it('refuses a split that does not fit the plate, and a list index that is not plain', () => {
    const drawer = { width: gridUnits(4), depth: gridUnits(3) };
    const split = (cols: number[], rows: number[]) =>
      prepareBaseplateChanges(
        stored,
        { summary: 'Split', set: [{ path: 'splitOverride', value: { cols, rows } }] },
        drawer
      );
    expect(split([1, 1], [3])).toMatchObject({ kind: 'refused', data: { path: 'splitOverride' } });
    expect(split([2, 2], [3]).kind).toBe('preview');
    const withSplit = {
      ...stored,
      splitOverride: { cols: [gridUnits(2), gridUnits(2)], rows: [gridUnits(3)] },
    };
    expect(
      prepareBaseplateChanges(withSplit, {
        summary: 'Split',
        set: [{ path: 'splitOverride.cols.01', value: 3 }],
      })
    ).toMatchObject({ kind: 'refused', data: { path: 'splitOverride.cols.01' } });
  });

  it('takes an object in any key order', () => {
    const prepared = run([
      { path: 'screwHoles', value: { headStyle: 'countersink', diameter: 3.4, enabled: true } },
    ]);
    expect(prepared.kind).toBe('preview');
  });

  describe('grid shift', () => {
    // An L inside its 4 x 3 cells of 20 mm, so its shift reaches half a pitch: 10 mm.
    const L: DrawerOutline = {
      vertices: [
        { x: 0, y: 0 },
        { x: 80, y: 0 },
        { x: 80, y: 30 },
        { x: 40, y: 30 },
        { x: 40, y: 60 },
        { x: 0, y: 60 },
      ],
      authoring: { kind: 'pen' },
    };
    // A point past the grid on the right: front and back padding push the point out faster than the plate grows.
    const ARROW: DrawerOutline = {
      vertices: [
        { x: 0, y: 0 },
        { x: 80, y: 0 },
        { x: 120, y: 30 },
        { x: 80, y: 60 },
        { x: 0, y: 60 },
      ],
      authoring: { kind: 'pen' },
    };
    const contextOf = (
      outline: DrawerOutline | undefined,
      shift: { gridShiftX?: number; gridShiftY?: number } = {}
    ): DrawerShiftContext => ({
      drawer: {
        width: gridUnits(4),
        depth: gridUnits(3),
        ...(outline === undefined ? {} : { outline }),
        ...(shift.gridShiftX === undefined ? {} : { gridShiftX: mm(shift.gridShiftX) }),
        ...(shift.gridShiftY === undefined ? {} : { gridShiftY: mm(shift.gridShiftY) }),
      },
      gridUnitMm: 20,
      gridUnitMmY: 20,
      stashedBy: () => 0,
    });
    const shift = (
      set: { path: string; value: unknown }[],
      context?: DrawerShiftContext,
      plate: StoredBaseplateParams = DEFAULT_BASEPLATE_PARAMS
    ) => prepareBaseplateChanges(plate, { summary: 'Even margins', set }, undefined, context);

    it('takes a shift in a shaped drawer, apart from the plate settings', () => {
      const context = contextOf(L);
      expect(drawerFrameShiftLimits(context.drawer, DEFAULT_BASEPLATE_PARAMS, 20, 20)).toEqual({
        x: 10,
        y: 10,
      });
      const prepared = shift([{ path: 'gridShiftX', value: 4 }], context);
      expect(prepared).toEqual({
        kind: 'preview',
        params: DEFAULT_BASEPLATE_PARAMS,
        changes: [{ path: 'gridShiftX', from: 0, to: 4 }],
        shift: { x: 4, y: 0 },
      });
    });

    it('keeps the current shift on the axis that the change leaves', () => {
      const prepared = shift(
        [{ path: 'gridShiftY', value: -10 }],
        contextOf(L, { gridShiftX: 3, gridShiftY: 2 })
      );
      expect(prepared).toMatchObject({
        kind: 'preview',
        changes: [{ path: 'gridShiftY', from: 2, to: -10 }],
        shift: { x: 3, y: -10 },
      });
    });

    it('refuses a shift past the limit, and does not clamp it', () => {
      expect(shift([{ path: 'gridShiftX', value: 10.5 }], contextOf(L))).toEqual({
        kind: 'refused',
        data: {
          outcome: 'refused',
          path: 'gridShiftX',
          reason:
            'gridShiftX can go from -10 to 10 mm with these settings, so 10.5 mm does not fit.',
        },
      });
      expect(shift([{ path: 'gridShiftY', value: -11 }], contextOf(L))).toMatchObject({
        kind: 'refused',
        data: { path: 'gridShiftY' },
      });
    });

    it('checks the shift against the padding of the same change', () => {
      const wide = contextOf(ARROW);
      expect(drawerFrameShiftLimits(wide.drawer, DEFAULT_BASEPLATE_PARAMS, 20, 20).x).toBe(20);
      expect(shift([{ path: 'gridShiftX', value: 25 }], wide)).toMatchObject({
        kind: 'refused',
        data: { path: 'gridShiftX' },
      });
      const padded = shift(
        [
          { path: 'gridShiftX', value: 25 },
          { path: 'paddingFront', value: 10 },
          { path: 'paddingBack', value: 10 },
        ],
        wide
      );
      expect(padded).toMatchObject({
        kind: 'preview',
        params: { paddingFront: 10, paddingBack: 10 },
        changes: [
          { path: 'paddingFront', from: 0, to: 10 },
          { path: 'paddingBack', from: 0, to: 10 },
          { path: 'gridShiftX', from: 0, to: 25 },
        ],
        shift: { x: 25, y: 0 },
      });
    });

    it('refuses a shift in a rectangle drawer, and says that padding sets its margins', () => {
      expect(shift([{ path: 'gridShiftX', value: 4 }], contextOf(undefined))).toMatchObject({
        kind: 'refused',
        data: { path: 'gridShiftX', reason: expect.stringContaining('padding sets the margins') },
      });
    });

    it('refuses a shift on a plate that does not sync with the layout', () => {
      expect(
        shift([{ path: 'gridShiftX', value: 4 }], contextOf(L), {
          ...DEFAULT_BASEPLATE_PARAMS,
          syncWithLayout: false,
        })
      ).toMatchObject({ kind: 'refused', data: { path: 'gridShiftX' } });
      expect(
        shift(
          [
            { path: 'syncWithLayout', value: false },
            { path: 'gridShiftX', value: 4 },
          ],
          contextOf(L)
        )
      ).toMatchObject({ kind: 'refused', data: { path: 'gridShiftX' } });
    });

    it('refuses a shift without the open layout', () => {
      expect(shift([{ path: 'gridShiftX', value: 4 }])).toMatchObject({
        kind: 'refused',
        data: { path: 'gridShiftX', reason: expect.stringContaining('needs the open layout') },
      });
      expect(shift([{ path: 'gridShiftY', value: 4 }])).toMatchObject({
        kind: 'refused',
        data: { path: 'gridShiftY', reason: expect.stringContaining('needs the open layout') },
      });
    });

    it('refuses a shift that is not a number, or a path inside it', () => {
      expect(shift([{ path: 'gridShiftX', value: '4' }], contextOf(L))).toMatchObject({
        kind: 'refused',
        data: { path: 'gridShiftX' },
      });
      expect(shift([{ path: 'gridShiftX.mm', value: 4 }], contextOf(L))).toMatchObject({
        kind: 'refused',
        data: { path: 'gridShiftX.mm' },
      });
    });
  });

  describe('Low-profile base', () => {
    const fits = (params: StoredBaseplateParams): boolean => params.magnetHoles;
    const lowProfile = (
      set: { path: string; value: unknown }[],
      context?: LowProfileContext,
      plate: StoredBaseplateParams = stored
    ) =>
      prepareBaseplateChanges(plate, { summary: 'Low plate', set }, undefined, undefined, context);
    const off: LowProfileContext = { lowProfileBase: undefined, snapClipFits: fits };

    it('takes it as a layout field, apart from the plate settings', () => {
      expect(
        lowProfile([{ path: 'lowProfileBase', value: true }], off, {
          ...stored,
          magnetHoles: true,
        })
      ).toEqual({
        kind: 'preview',
        params: { ...stored, magnetHoles: true },
        changes: [{ path: 'lowProfileBase', from: false, to: true }],
        lowProfileBase: true,
      });
      expect(
        lowProfile([{ path: 'lowProfileBase', value: false }], {
          lowProfileBase: true,
          snapClipFits: () => false,
        })
      ).toMatchObject({
        kind: 'preview',
        changes: [{ path: 'lowProfileBase', from: true, to: false }],
        lowProfileBase: false,
      });
    });

    it('checks the snap clips on the proposed settings, and only to turn it on', () => {
      expect(lowProfile([{ path: 'lowProfileBase', value: true }], off)).toMatchObject({
        kind: 'refused',
        data: { path: 'lowProfileBase', reason: expect.stringContaining('connectorStyle') },
      });
      expect(
        lowProfile(
          [
            { path: 'lowProfileBase', value: true },
            { path: 'magnetHoles', value: true },
          ],
          off
        )
      ).toMatchObject({ kind: 'preview', lowProfileBase: true });
      expect(
        lowProfile([{ path: 'lowProfileBase', value: true }], {
          lowProfileBase: true,
          snapClipFits: () => false,
        })
      ).toMatchObject({ kind: 'preview', changes: [], lowProfileBase: true });
    });

    it('refuses it when the rule throws', () => {
      const broken: LowProfileContext = {
        lowProfileBase: undefined,
        snapClipFits: () => {
          throw new Error('broken');
        },
      };
      expect(lowProfile([{ path: 'lowProfileBase', value: true }], broken)).toMatchObject({
        kind: 'refused',
        data: { path: 'lowProfileBase' },
      });
    });

    it('refuses it without the open layout, a value that is not true or false, or a path inside it', () => {
      expect(lowProfile([{ path: 'lowProfileBase', value: true }])).toMatchObject({
        kind: 'refused',
        data: { path: 'lowProfileBase', reason: expect.stringContaining('needs the open layout') },
      });
      expect(lowProfile([{ path: 'lowProfileBase', value: 'yes' }], off)).toMatchObject({
        kind: 'refused',
        data: { path: 'lowProfileBase' },
      });
      expect(lowProfile([{ path: 'lowProfileBase.on', value: true }], off)).toMatchObject({
        kind: 'refused',
        data: { path: 'lowProfileBase.on' },
      });
    });
  });

  it('takes nothing but the tool input, and names what does not fit it', () => {
    expect(prepareBaseplateChanges(stored, { summary: 'x', set: [] })).toMatchObject({
      kind: 'refused',
      data: { path: null, reason: expect.stringContaining('set:') },
    });
    expect(run([{ path: 'paddingLeft', value: Number.NaN }])).toMatchObject({
      kind: 'refused',
      data: { path: 'paddingLeft', reason: expect.stringContaining('value:') },
    });
  });
});
