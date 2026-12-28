import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { migrateParams } from '@/features/bin-designer/constants/paramMigration';
import { DEFAULT_TEXT_STYLE_DEFAULTS } from '@/features/bin-designer/types/text';

type MigrateInput = Parameters<typeof migrateParams>[0];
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
