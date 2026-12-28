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
  const angleDeg = { left: 5, right: 5, front: 5, back: 5 };
  const DRAFT = { profile: 'draft', bandHeight: 0, left: 0, right: 0, front: 0, back: 0, angleDeg };
  const withTaper = (taper: unknown) => open({ overhang: { ...SIDES, taper } });
  const withTray = (style: string, trayBottom: unknown) => open({ base: { style, trayBottom } });
  const withGrid = (customGrid: unknown) => open({ slotConfig: { customGrid } });

  it.each(Object.keys(TAPER))('has a straight wall with no taper.%s', (key) => {
    const straight = withTaper(without(TAPER, key));
    expect(straight.overhang).toStrictEqual(SIDES);
    expect(isStorable(straight)).toBe(true);
  });

  it.each(['bandHeight', ...Object.keys(SIDES)])('is the same draft with no %s', (key) => {
    const draft = withTaper(without(DRAFT, key));
    expect(draft).toEqual(withTaper(DRAFT));
    expect(isStorable(draft)).toBe(true);
  });

  const TRAY_PATHS = Object.entries(DEFAULT_TRAY_BOTTOM).flatMap(([key, part]) => [
    key,
    ...(typeof part === 'object' ? Object.keys(part).map((inner) => `${key}.${inner}`) : []),
  ]);
  it.each([
    ...TRAY_PATHS.map((path) => without(DEFAULT_TRAY_BOTTOM, path)),
    { attachment: 'slide', retentionMagnet: { diameter: 6, depth: 2 } },
  ])('gives a later lid base the same tray: %j', (tray) => {
    const idle = withTray('standard', tray);
    expect(isStorable(idle)).toBe(true);
    expect(withTray('lid', idle.base.trayBottom)).toEqual(withTray('lid', tray));
  });

  it.each(['cols', 'rows', 'cells'])('has one cell with no customGrid.%s', (key) => {
    const { slotConfig } = withGrid(without({ cols: 2, rows: 1, cells: [0, 1] }, key));
    expect(slotConfig.customGrid).toEqual({ cols: 1, rows: 1, cells: [0] });
  });

  it.each(['x', 'y'])('has the default for an absent %s of a text offset', (key) => {
    const textStyle = { offset: without({ x: 2, y: 2 }, key) };
    const { label, cutouts } = open({ label: { textStyle }, cutouts: [{ id: 'a', textStyle }] });
    const offset = { x: 0, y: 0, ...textStyle.offset };
    expect([label, ...cutouts].map((part) => part.textStyle?.offset)).toEqual([offset, offset]);
  });

  it.each([['8'], [null], [Infinity]])('is refused with a size of %j', (value) => {
    const taper = { ...TAPER, left: value };
    const designs = [
      ...[taper, without(taper, 'right'), { ...DRAFT, left: value }, value].map(withTaper),
      ...[value, { extraHeightMm: value }, { clickRails: value }].map((tray) =>
        withTray('standard', tray)
      ),
      ...[value, { cols: value }].map(withGrid),
    ];
    expect(designs.map(isStorable)).toEqual(designs.map(() => false));
  });
});
