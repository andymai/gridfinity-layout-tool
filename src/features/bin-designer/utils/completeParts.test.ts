import { describe, expect, it } from 'vitest';
import { migrateParams } from '../constants/paramMigration';
import { DEFAULT_TRAY_BOTTOM } from '../types/base';
import type { BinParams } from '../types';
import { toStorable } from './storableParams';

type Json = Record<string, unknown>;

const SIDES = { left: 4, right: 4, front: 4, back: 4 };
const TAPER = { profile: 'chamfer', bandHeight: 8, left: 3, right: 3, front: 3, back: 3 };
const angleDeg = { left: 5, right: 5, front: 5, back: 5 };
const DRAFT = { profile: 'draft', bandHeight: 0, left: 0, right: 0, front: 0, back: 0, angleDeg };

function without(part: object, path: string): Json {
  const [key, inner] = path.split('.');
  const rest = inner && { ...(part as Record<string, Json>)[key], [inner]: undefined };
  return JSON.parse(JSON.stringify({ ...part, [key]: rest })) as Json;
}

const open = (raw: Json): BinParams | undefined => toStorable(raw)?.params;
const withTaper = (taper: unknown) => open({ overhang: { ...SIDES, taper } });
const withTray = (style: string, trayBottom: unknown) => open({ base: { style, trayBottom } });
const withGrid = (customGrid: unknown) => open({ slotConfig: { customGrid } });

describe('a part of a design with a setting missing', () => {
  it.each(Object.keys(TAPER))('has a straight wall with no taper.%s', (key) => {
    expect(withTaper(without(TAPER, key))?.overhang).toStrictEqual(SIDES);
  });

  it.each(['bandHeight', ...Object.keys(SIDES)])('is the same draft with no %s', (key) => {
    const draft = withTaper(without(DRAFT, key));
    expect(draft?.overhang?.taper?.profile).toBe('draft');
    expect(draft).toEqual(withTaper(DRAFT));
  });

  it('is the same draft with only its angles', () => {
    expect(withTaper({ profile: 'draft', angleDeg })).toEqual(withTaper(DRAFT));
  });

  const TRAY_PATHS = Object.entries(DEFAULT_TRAY_BOTTOM).flatMap(([key, part]) => [
    key,
    ...(typeof part === 'object' ? Object.keys(part).map((inner) => `${key}.${inner}`) : []),
  ]);
  it.each([
    ...TRAY_PATHS.map((path) => without(DEFAULT_TRAY_BOTTOM, path)),
    { attachment: 'slide', retentionMagnet: { diameter: 6, depth: 2 } },
  ])('gives a later lid base the same tray: %j', (tray) => {
    const idle = withTray('standard', tray)?.base.trayBottom;
    expect(Object.keys(idle ?? {})).toEqual(
      expect.arrayContaining(Object.keys(DEFAULT_TRAY_BOTTOM))
    );
    const asLid = migrateParams({ base: { style: 'lid', trayBottom: tray } } as never);
    expect(withTray('lid', idle)).toEqual(asLid);
  });

  it.each(['cols', 'rows', 'cells'])('has one cell with no customGrid.%s', (key) => {
    const opened = withGrid(without({ cols: 2, rows: 1, cells: [0, 1] }, key));
    expect(opened?.slotConfig.customGrid).toEqual({ cols: 1, rows: 1, cells: [0] });
  });

  it.each(['x', 'y'])('has the default for an absent %s of a text offset', (key) => {
    const textStyle = { offset: without({ x: 2, y: 2 }, key) };
    const cutout = { id: 'a', shape: 'circle', x: 0, y: 0, width: 9, depth: 9, cutDepth: 3 };
    const label = { textStyle };
    const opened = open({ label, cutouts: [{ ...cutout, rotation: 0, textStyle }] });
    const parts = [opened?.label, ...(opened?.cutouts ?? [])];
    const offset = { x: 0, y: 0, ...textStyle.offset };
    expect(parts.map((part) => part?.textStyle?.offset)).toEqual([offset, offset]);
  });

  it.each([['8'], [null], [Infinity]])('is refused with a size of %j', (value) => {
    const taper = { ...TAPER, left: value };
    const designs = [
      ...[taper, without(taper, 'right'), value].map(withTaper),
      ...[value, { extraHeightMm: value }, { clickRails: value }].map((tray) =>
        withTray('standard', tray)
      ),
      ...[value, { cols: value }].map(withGrid),
    ];
    expect(designs).toEqual(designs.map(() => undefined));
  });
});
