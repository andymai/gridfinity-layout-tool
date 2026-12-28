import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { migrateParams } from '@/features/bin-designer/constants/paramMigration';
import { DEFAULT_TRAY_BOTTOM } from '@/features/bin-designer/types';
import { DEFAULT_TEXT_STYLE_DEFAULTS } from '@/features/bin-designer/types/text';
import { isStorable } from '@/features/bin-designer/utils/storableParams';

type Json = Record<string, unknown>;

const { params } = JSON.parse(
  readFileSync(join(process.cwd(), 'docs/schemas/examples/bin-design-full.json'), 'utf8')
) as { params: Record<string, Json> };

const open = (stored: Json) => migrateParams(stored);
const withOffset = (offset: unknown): Json => ({
  textDefaults: { ...DEFAULT_TEXT_STYLE_DEFAULTS, offset },
});

describe('a stored design', () => {
  it.each(['x', 'y'] as const)('gets the default for an absent textDefaults.offset.%s', (axis) => {
    const other = axis === 'x' ? 'y' : 'x';
    const { offset } = open(withOffset({ [other]: 2 })).textDefaults;
    expect(offset).toEqual({ ...DEFAULT_TEXT_STYLE_DEFAULTS.offset, [other]: 2 });
  });

  it.each(['abc', null, [1, 2], 5])(
    'gets the default for a textDefaults.offset of %j',
    (offset) => {
      expect(open(withOffset(offset)).textDefaults.offset).toEqual(
        DEFAULT_TEXT_STYLE_DEFAULTS.offset
      );
    }
  );

  it('keeps each null that the schema permits', () => {
    const side = { enabled: true, width: null, height: null, cornerRadius: null };
    const nulls = { widthMm: null, depthMm: null, cornerRadiusTop: null, cornerRadiusBottom: null };
    const cutout = { ...(params.walls.front as Json), ...nulls };
    const loaded = open({
      ...params,
      handles: { ...params.handles, front: side },
      walls: { ...params.walls, front: cutout },
      lid: { ...params.lid, grip: { mode: 'none', heightMm: null } },
    });
    expect(loaded.handles.front).toEqual(side);
    expect(loaded.walls.front).toEqual(cutout);
    expect(loaded.lid.grip.heightMm).toBeNull();
  });

  it('keeps the settings that this version does not know, at each depth', () => {
    const next = { mode: null, size: 'auto' };
    const loaded = open({
      ...params,
      next,
      empty: null,
      base: { ...params.base, next: null },
      overhang: { ...params.overhang, next },
    });
    expect(loaded).toMatchObject({ next, empty: null, base: { next: null }, overhang: { next } });
  });

  it('keeps a label text offset with a null axis, which reads as 0', () => {
    const textStyle = { offset: { x: 3, y: null } };
    expect(open({ label: { ...params.label, textStyle } }).label.textStyle).toEqual(textStyle);
  });
});

describe('a part of a design with a setting missing', () => {
  const without = (part: object, path: string): Json => {
    const [key, inner] = path.split('.');
    const rest = inner && { ...(part as Record<string, Json>)[key], [inner]: undefined };
    return JSON.parse(JSON.stringify({ ...part, [key]: rest })) as Json;
  };
  const SIDES = { left: 4, right: 4, front: 4, back: 4 };
  const TAPER = { profile: 'chamfer', bandHeight: 8, left: 3, right: 3, front: 3, back: 3 };
  const withTaper = (taper: unknown) => open({ overhang: { ...SIDES, taper } });
  const withTray = (style: string, trayBottom: unknown) => open({ base: { style, trayBottom } });
  const withGrid = (customGrid: unknown) => open({ slotConfig: { customGrid } });

  it.each(Object.keys(TAPER))('has a straight wall with no taper.%s', (key) => {
    const straight = withTaper(without(TAPER, key));
    expect(straight.overhang).toStrictEqual(SIDES);
    expect(isStorable(straight)).toBe(true);
  });

  it('stays a draft with no band height', () => {
    const angleDeg = { left: 5, right: 5, front: 5, back: 5 };
    const draft = withTaper({ ...TAPER, profile: 'draft', angleDeg });
    const noBand = withTaper(without({ ...TAPER, profile: 'draft', angleDeg }, 'bandHeight'));
    expect(noBand.overhang?.taper).toEqual({ ...draft.overhang?.taper, bandHeight: 0 });
    expect(isStorable(noBand)).toBe(true);
  });

  const TRAY_PATHS = Object.entries(DEFAULT_TRAY_BOTTOM).flatMap(([key, part]) => [
    key,
    ...(typeof part === 'object' ? Object.keys(part).map((inner) => `${key}.${inner}`) : []),
  ]);
  it.each(TRAY_PATHS)('has the default for an absent trayBottom.%s', (path) => {
    const tray = without(DEFAULT_TRAY_BOTTOM, path);
    expect(withTray('standard', tray).base.trayBottom).toEqual(DEFAULT_TRAY_BOTTOM);
    expect(isStorable(withTray('standard', tray)) && isStorable(withTray('lid', tray))).toBe(true);
  });

  it('keeps the settings of a tray that are there', () => {
    const { trayBottom } = withTray('standard', { attachment: 'friction' }).base;
    expect(trayBottom).toEqual({ ...DEFAULT_TRAY_BOTTOM, attachment: 'friction' });
  });

  it.each(['cols', 'rows', 'cells'])('has one cell with no customGrid.%s', (key) => {
    const { slotConfig } = withGrid(without({ cols: 2, rows: 1, cells: [0, 1] }, key));
    expect(slotConfig.customGrid).toEqual({ cols: 1, rows: 1, cells: [0] });
  });

  it.each(['x', 'y'])('has the default for an absent label.textStyle.offset.%s', (key) => {
    const offset = without({ x: 2, y: 2 }, key);
    const { textStyle } = open({ label: { textStyle: { offset } } }).label;
    expect(textStyle?.offset).toEqual({ x: 0, y: 0, ...offset });
  });

  it.each([['8'], [null], [Infinity]])('is still refused with a value of %j', (value) => {
    const taper = { ...TAPER, left: value };
    const designs = [
      ...[taper, without(taper, 'right'), { ...taper, profile: 'draft' }, value].map(withTaper),
      ...[value, { extraHeightMm: value }, { clickRails: value }].map((tray) =>
        withTray('standard', tray)
      ),
      ...[value, { cols: value }].map(withGrid),
    ];
    expect(designs.map(isStorable)).toEqual(designs.map(() => false));
  });
});
