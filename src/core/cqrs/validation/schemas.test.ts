/**
 * Tests for command payload Zod schemas.
 */

import { describe, it, expect } from 'vitest';
import * as z from 'zod';
import { COMMAND_SCHEMAS, getCommandSchema } from './schemas';
import type { CommandType } from '../commands';
import { v2Commands } from '../v2/registry';

const binPayload = {
  layerId: 'layer_1',
  x: 0,
  y: 0,
  width: 1,
  depth: 1,
  height: 3,
  category: 'cat_1',
  label: '',
  notes: '',
};

// === Schema registry completeness ===

describe('COMMAND_SCHEMAS', () => {
  const ALL_COMMAND_TYPES: ReadonlyArray<CommandType> = [
    'bin.add',
    'bin.update',
    'bin.delete',
    'bin.deleteBatch',
    'bin.duplicate',
    'bin.moveToStaging',
    'bin.moveToStagingBatch',
    'bin.restoreFromStaging',
    'bin.moveFromStaging',
    'bin.fillLayer',
    'bin.fillGaps',
    'bin.expandToFit',
    'bin.clearLayer',
    'layer.add',
    'layer.update',
    'layer.delete',
    'layer.reorder',
    'category.add',
    'category.update',
    'category.delete',
    'drawer.update',
    'layout.setName',
    'layout.setPrintBedSize',
    'layout.setGridUnitMm',
    'layout.setHeightUnitMm',
    'layout.setLowProfileBase',
    'layout.setBaseplateParams',
    'layout.setActiveBaseplate',
    'layout.applyChangeSet',
  ];

  it('has schemas for all original domain command types', () => {
    for (const type of ALL_COMMAND_TYPES) {
      expect(COMMAND_SCHEMAS[type], `Missing schema for ${type}`).toBeDefined();
    }
  });

  it('has exactly 43 schemas', () => {
    const registeredCount = Object.keys(COMMAND_SCHEMAS).length;
    expect(registeredCount).toBe(43);
  });

  it.each(v2Commands.map((def) => [def.type, def] as const))(
    'checks %s with the schema that types its handler',
    (type, def) => {
      expect(getCommandSchema(type)).toBe(def.payload);
    }
  );
});

describe('getCommandSchema', () => {
  it('returns a schema for known command types', () => {
    expect(getCommandSchema('bin.add')).toBeDefined();
    expect(getCommandSchema('layer.delete')).toBeDefined();
  });

  it('returns undefined for unknown command types', () => {
    expect(getCommandSchema('unknown.command')).toBeUndefined();
  });
});

// === Bin command schemas ===

describe('bin.add schema', () => {
  const schema = getCommandSchema('bin.add');
  if (!schema) throw new Error("missing schema for 'bin.add'");

  it('accepts valid payload', () => {
    const result = z.safeParse(schema, {
      layerId: 'layer-1',
      x: 0,
      y: 0,
      width: 2,
      depth: 3,
      height: 3,
      category: 'cat-1',
      label: 'Tools',
      notes: '',
    });
    expect(result.success).toBe(true);
  });

  it.each([
    { overhang: { left: -5, right: 0, front: 0, back: 0 } },
    { marginTaper: { profile: 'wavy', bandHeight: 2 } },
    { overhang: { left: 1, right: 0, front: 0, back: 0, taper: {} } },
    { extendToMargin: 'yes' },
    { locked: 1 },
  ])('refuses a malformed %o', (field) => {
    expect(z.safeParse(schema, { ...binPayload, ...field }).success).toBe(false);
  });

  it('keeps a slant on an added bin', () => {
    const result = z.safeParse(schema, {
      layerId: 'layer-1',
      x: 0,
      y: 0,
      width: 1,
      depth: 2,
      height: 6,
      category: 'cat-1',
      label: '',
      notes: '',
      slant: { angleDeg: 45, side: 'right' },
    });
    expect(result.success && (result.data as { slant?: unknown }).slant).toEqual({
      angleDeg: 45,
      side: 'right',
    });
  });

  it('accepts payload with optional fields', () => {
    const result = z.safeParse(schema, {
      layerId: 'layer-1',
      x: 1.5,
      y: 2.5,
      width: 1,
      depth: 1,
      height: 2,
      category: 'cat-1',
      label: '',
      notes: 'some notes',
      clearanceHeight: 1,
      customProperties: { color: 'red' },
      linkedDesignId: 'design-1',
    });
    expect(result.success).toBe(true);
  });

  it('rejects negative coordinates', () => {
    const result = z.safeParse(schema, {
      layerId: 'layer-1',
      x: -1,
      y: 0,
      width: 1,
      depth: 1,
      height: 2,
      category: 'cat-1',
      label: '',
      notes: '',
    });
    expect(result.success).toBe(false);
  });

  it('rejects zero-width bins', () => {
    const result = z.safeParse(schema, {
      layerId: 'layer-1',
      x: 0,
      y: 0,
      width: 0,
      depth: 1,
      height: 2,
      category: 'cat-1',
      label: '',
      notes: '',
    });
    expect(result.success).toBe(false);
  });

  it('rejects width exceeding GRID_MAX', () => {
    const result = z.safeParse(schema, {
      layerId: 'layer-1',
      x: 0,
      y: 0,
      width: 51,
      depth: 1,
      height: 2,
      category: 'cat-1',
      label: '',
      notes: '',
    });
    expect(result.success).toBe(false);
  });

  it('accepts a height of 1 and rejects a height below it', () => {
    const accepts = (height: number) =>
      z.safeParse(schema, {
        layerId: 'layer-1',
        x: 0,
        y: 0,
        width: 1,
        depth: 1,
        height,
        category: 'cat-1',
        label: '',
        notes: '',
      }).success;
    expect(accepts(1)).toBe(true);
    expect(accepts(0.99)).toBe(false);
  });

  it('rejects missing required fields', () => {
    const result = z.safeParse(schema, { layerId: 'layer-1' });
    expect(result.success).toBe(false);
  });

  it('rejects labels exceeding max length', () => {
    const result = z.safeParse(schema, {
      layerId: 'layer-1',
      x: 0,
      y: 0,
      width: 1,
      depth: 1,
      height: 2,
      category: 'cat-1',
      label: 'a'.repeat(25),
      notes: '',
    });
    expect(result.success).toBe(false);
  });

  it('rejects empty layerId', () => {
    const result = z.safeParse(schema, {
      layerId: '',
      x: 0,
      y: 0,
      width: 1,
      depth: 1,
      height: 2,
      category: 'cat-1',
      label: '',
      notes: '',
    });
    expect(result.success).toBe(false);
  });
});

describe('bin.update schema', () => {
  const schema = getCommandSchema('bin.update');
  if (!schema) throw new Error("missing schema for 'bin.update'");

  it('accepts a height of 1 and rejects a height below it', () => {
    const accepts = (height: number) =>
      z.safeParse(schema, { id: 'bin-1', updates: { height } }).success;
    expect(accepts(1)).toBe(true);
    expect(accepts(0.99)).toBe(false);
  });

  it('accepts valid partial update', () => {
    const result = z.safeParse(schema, {
      id: 'bin-1',
      updates: { label: 'New label' },
    });
    expect(result.success).toBe(true);
  });

  it('accepts empty updates', () => {
    const result = z.safeParse(schema, {
      id: 'bin-1',
      updates: {},
    });
    expect(result.success).toBe(true);
  });

  it('rejects missing id', () => {
    const result = z.safeParse(schema, { updates: { label: 'hi' } });
    expect(result.success).toBe(false);
  });

  // The validate middleware gates dispatch on THIS schema, separately from the
  // v2 command's own payload schema. Both have to admit the overhang shapes or
  // the inspector's Reset fails at runtime while handler tests still pass.
  it('accepts an explicit overhang', () => {
    const result = z.safeParse(schema, {
      id: 'bin-1',
      updates: { overhang: { enabled: true, left: 0, right: 14, front: 0, back: 0 } },
    });
    expect(result.success).toBe(true);
  });

  it('accepts null to clear the overhang', () => {
    const result = z.safeParse(schema, { id: 'bin-1', updates: { overhang: null } });
    expect(result.success).toBe(true);
  });

  it('accepts a placed slant, null to clear it, and refuses one past the ceiling', () => {
    const update = (slant: unknown) =>
      z.safeParse(schema, { id: 'bin-1', updates: { slant } }).success;
    expect(update({ angleDeg: 40, side: 'back', endSupport: true })).toBe(true);
    expect(update(null)).toBe(true);
    expect(update({ angleDeg: 75, side: 'back' })).toBe(false);
    expect(update({ angleDeg: 30, side: 'up' })).toBe(false);
  });

  it('rejects an inward (negative) overhang side', () => {
    const result = z.safeParse(schema, {
      id: 'bin-1',
      updates: { overhang: { left: -5, right: 0, front: 0, back: 0 } },
    });
    expect(result.success).toBe(false);
  });

  it('accepts null to clear the linked design', () => {
    const result = z.safeParse(schema, { id: 'bin-1', updates: { linkedDesignId: null } });
    expect(result.success).toBe(true);
  });

  it('accepts a draft margin taper and refuses a lean past 45 degrees', () => {
    const update = (angleDeg: number) =>
      z.safeParse(schema, {
        id: 'bin-1',
        updates: { marginTaper: { profile: 'draft', bandHeight: 0, enabled: true, angleDeg } },
      }).success;
    expect(update(5)).toBe(true);
    expect(update(46)).toBe(false);
  });
});

describe('bin.deleteBatch schema', () => {
  const schema = getCommandSchema('bin.deleteBatch');
  if (!schema) throw new Error("missing schema for 'bin.deleteBatch'");

  it('accepts array with IDs', () => {
    const result = z.safeParse(schema, { ids: ['bin-1', 'bin-2'] });
    expect(result.success).toBe(true);
  });

  it('rejects empty array', () => {
    const result = z.safeParse(schema, { ids: [] });
    expect(result.success).toBe(false);
  });
});

describe('bin.restoreFromStaging schema', () => {
  const schema = getCommandSchema('bin.restoreFromStaging');
  if (!schema) throw new Error("missing schema for 'bin.restoreFromStaging'");

  it('accepts ids and a layer', () => {
    const result = z.safeParse(schema, { ids: ['bin-1'], layerId: 'layer-1' });
    expect(result.success).toBe(true);
  });

  it('rejects an empty id list or a missing layer', () => {
    expect(z.safeParse(schema, { ids: [], layerId: 'layer-1' }).success).toBe(false);
    expect(z.safeParse(schema, { ids: ['bin-1'] }).success).toBe(false);
  });
});

describe('bin.moveFromStaging schema', () => {
  const schema = getCommandSchema('bin.moveFromStaging');
  if (!schema) throw new Error("missing schema for 'bin.moveFromStaging'");

  it('accepts valid payload', () => {
    const result = z.safeParse(schema, {
      id: 'bin-1',
      layerId: 'layer-1',
      x: 3,
      y: 5,
    });
    expect(result.success).toBe(true);
  });

  it('rejects negative x', () => {
    const result = z.safeParse(schema, {
      id: 'bin-1',
      layerId: 'layer-1',
      x: -1,
      y: 0,
    });
    expect(result.success).toBe(false);
  });
});

describe('bin.fillLayer schema', () => {
  const schema = getCommandSchema('bin.fillLayer');
  if (!schema) throw new Error("missing schema for 'bin.fillLayer'");

  it('accepts valid payload', () => {
    const result = z.safeParse(schema, {
      layerId: 'layer-1',
      width: 1,
      depth: 1,
      categoryId: 'cat-1',
    });
    expect(result.success).toBe(true);
  });

  it('accepts optional halfGridMode', () => {
    const result = z.safeParse(schema, {
      layerId: 'layer-1',
      width: 2,
      depth: 2,
      categoryId: 'cat-1',
      halfGridMode: true,
    });
    expect(result.success).toBe(true);
  });

  it('rejects halfGridMode as string', () => {
    const result = z.safeParse(schema, {
      layerId: 'layer-1',
      width: 2,
      depth: 2,
      categoryId: 'cat-1',
      halfGridMode: 'yes',
    });
    expect(result.success).toBe(false);
  });
});

// === Layer command schemas ===

describe('layer.add schema', () => {
  const schema = getCommandSchema('layer.add');
  if (!schema) throw new Error("missing schema for 'layer.add'");

  it('accepts empty object', () => {
    const result = z.safeParse(schema, {});
    expect(result.success).toBe(true);
  });
});

describe('layer.update schema', () => {
  const schema = getCommandSchema('layer.update');
  if (!schema) throw new Error("missing schema for 'layer.update'");

  it('accepts valid update', () => {
    const result = z.safeParse(schema, {
      id: 'layer-1',
      updates: { name: 'Bottom', height: 3 },
    });
    expect(result.success).toBe(true);
  });

  it('rejects height below MIN_LAYER_HEIGHT', () => {
    const result = z.safeParse(schema, {
      id: 'layer-1',
      updates: { height: 1 },
    });
    expect(result.success).toBe(false);
  });
});

describe('layer.reorder schema', () => {
  const schema = getCommandSchema('layer.reorder');
  if (!schema) throw new Error("missing schema for 'layer.reorder'");

  it('accepts valid indices', () => {
    const result = z.safeParse(schema, { fromIndex: 0, toIndex: 2 });
    expect(result.success).toBe(true);
  });

  it('rejects negative indices', () => {
    const result = z.safeParse(schema, { fromIndex: -1, toIndex: 0 });
    expect(result.success).toBe(false);
  });

  it('rejects non-integer indices', () => {
    const result = z.safeParse(schema, { fromIndex: 0.5, toIndex: 1 });
    expect(result.success).toBe(false);
  });
});

// === Category command schemas ===

describe('category.add schema', () => {
  const schema = getCommandSchema('category.add');
  if (!schema) throw new Error("missing schema for 'category.add'");

  it('accepts valid payload', () => {
    const result = z.safeParse(schema, { name: 'Tools', color: '#ff0000' });
    expect(result.success).toBe(true);
  });

  it('rejects empty name', () => {
    const result = z.safeParse(schema, { name: '', color: '#ff0000' });
    expect(result.success).toBe(false);
  });

  it('rejects name exceeding max length', () => {
    const result = z.safeParse(schema, { name: 'a'.repeat(25), color: '#ff0000' });
    expect(result.success).toBe(false);
  });
});

// === Drawer / layout command schemas ===

describe('drawer.update schema', () => {
  const schema = getCommandSchema('drawer.update');
  if (!schema) throw new Error("missing schema for 'drawer.update'");

  it('accepts partial update', () => {
    const result = z.safeParse(schema, { width: 10 });
    expect(result.success).toBe(true);
  });

  it('accepts empty update', () => {
    const result = z.safeParse(schema, {});
    expect(result.success).toBe(true);
  });

  it('accepts a bin shift of up to one cell in half units', () => {
    expect(z.safeParse(schema, { shiftBins: { x: -0.5, y: 0 } }).success).toBe(true);
    expect(z.safeParse(schema, { shiftBins: { x: -0.3, y: 0 } }).success).toBe(false);
    expect(z.safeParse(schema, { shiftBins: { x: 2, y: 0 } }).success).toBe(false);
  });

  it('accepts fractional edge values', () => {
    const result = z.safeParse(schema, {
      fractionalEdgeX: 'start',
      fractionalEdgeY: 'end',
    });
    expect(result.success).toBe(true);
  });

  it('rejects invalid fractional edge', () => {
    const result = z.safeParse(schema, { fractionalEdgeX: 'middle' });
    expect(result.success).toBe(false);
  });

  it('rejects width below GRID_MIN', () => {
    const result = z.safeParse(schema, { width: 0.2 });
    expect(result.success).toBe(false);
  });

  it('rejects width above GRID_MAX', () => {
    const result = z.safeParse(schema, { width: 51 });
    expect(result.success).toBe(false);
  });
});

describe('layout.setName schema', () => {
  const schema = getCommandSchema('layout.setName');
  if (!schema) throw new Error("missing schema for 'layout.setName'");

  it('accepts valid name', () => {
    const result = z.safeParse(schema, { name: 'My Layout' });
    expect(result.success).toBe(true);
  });

  it('rejects empty name', () => {
    const result = z.safeParse(schema, { name: '' });
    expect(result.success).toBe(false);
  });

  it('rejects name exceeding max length', () => {
    const result = z.safeParse(schema, { name: 'a'.repeat(65) });
    expect(result.success).toBe(false);
  });
});

describe('layout.setPrintBedSize schema', () => {
  const schema = getCommandSchema('layout.setPrintBedSize');
  if (!schema) throw new Error("missing schema for 'layout.setPrintBedSize'");

  it('accepts valid size', () => {
    const result = z.safeParse(schema, { size: 256 });
    expect(result.success).toBe(true);
  });

  it('rejects zero size', () => {
    const result = z.safeParse(schema, { size: 0 });
    expect(result.success).toBe(false);
  });

  it('rejects negative size', () => {
    const result = z.safeParse(schema, { size: -10 });
    expect(result.success).toBe(false);
  });
});

describe('layout.setBaseplateParams schema', () => {
  const schema = getCommandSchema('layout.setBaseplateParams');
  if (!schema) throw new Error("missing schema for 'layout.setBaseplateParams'");

  it('accepts valid params', () => {
    const result = z.safeParse(schema, {
      params: {
        magnetHoles: true,
        magnetDiameter: 6.5,
        magnetDepth: 2,
        paddingLeft: 0,
        paddingRight: 0,
        paddingFront: 0,
        paddingBack: 0,
      },
    });
    expect(result.success).toBe(true);
  });

  it.each([
    { overTile: 'yes' },
    { detachMargins: 1 },
    { magnetCrushRibs: 'on' },
    { fractionalEdgeX: 'middle' },
    { connectorFitOffset: 5 },
  ])('refuses a malformed %o', (field) => {
    const params = {
      magnetHoles: true,
      magnetDiameter: 6.5,
      magnetDepth: 2,
      paddingLeft: 0,
      paddingRight: 0,
      paddingFront: 0,
      paddingBack: 0,
    };
    expect(z.safeParse(schema, { params }).success).toBe(true);
    expect(z.safeParse(schema, { params: { ...params, ...field } }).success).toBe(false);
  });

  it('accepts params with optional fields', () => {
    const result = z.safeParse(schema, {
      params: {
        magnetHoles: false,
        magnetDiameter: 6.5,
        magnetDepth: 2,
        paddingLeft: 5,
        paddingRight: 5,
        paddingFront: 5,
        paddingBack: 5,
        connectorNubs: true,
        syncWithLayout: false,
        baseplateWidth: 10,
        baseplateDepth: 8,
      },
    });
    expect(result.success).toBe(true);
  });

  it('keeps two-decimal magnet diameters', () => {
    const result = z.safeParse(schema, {
      params: {
        magnetHoles: true,
        magnetDiameter: 6.45,
        magnetDepth: 2,
        paddingLeft: 0,
        paddingRight: 0,
        paddingFront: 0,
        paddingBack: 0,
        mountMagnets: { enabled: true, diameter: 6.45, depth: 2 },
      },
    });
    expect(result.success).toBe(true);
    const parsed = result.data as {
      params: { magnetDiameter: number; mountMagnets: { diameter: number } };
    };
    expect(parsed.params.magnetDiameter).toBe(6.45);
    expect(parsed.params.mountMagnets.diameter).toBe(6.45);
  });

  it('rejects magnetDiameter below 0.5', () => {
    const result = z.safeParse(schema, {
      params: {
        magnetHoles: true,
        magnetDiameter: 0.1,
        magnetDepth: 2,
        paddingLeft: 0,
        paddingRight: 0,
        paddingFront: 0,
        paddingBack: 0,
      },
    });
    expect(result.success).toBe(false);
  });

  it('accepts lightweight, cornerRadius, and cornerRadii', () => {
    const result = z.safeParse(schema, {
      params: {
        magnetHoles: true,
        magnetDiameter: 6.5,
        magnetDepth: 2,
        paddingLeft: 0,
        paddingRight: 0,
        paddingFront: 0,
        paddingBack: 0,
        lightweight: true,
        cornerRadius: 2.5,
        cornerRadii: { tl: 2.5, tr: 2.5, bl: 2.5, br: 2.5 },
      },
    });
    expect(result.success).toBe(true);
  });

  it('accepts a corner radius past 200 mm and rejects one past the bound', () => {
    const withRadius = (cornerRadius: number) =>
      z.safeParse(schema, {
        params: {
          magnetHoles: true,
          magnetDiameter: 6.5,
          magnetDepth: 2,
          paddingLeft: 0,
          paddingRight: 0,
          paddingFront: 0,
          paddingBack: 0,
          cornerRadius,
        },
      }).success;
    expect(withRadius(250)).toBe(true);
    expect(withRadius(5101)).toBe(false);
  });

  it('rejects negative cornerRadius', () => {
    const result = z.safeParse(schema, {
      params: {
        magnetHoles: true,
        magnetDiameter: 6.5,
        magnetDepth: 2,
        paddingLeft: 0,
        paddingRight: 0,
        paddingFront: 0,
        paddingBack: 0,
        cornerRadius: -1,
      },
    });
    expect(result.success).toBe(false);
  });

  it('rejects cornerRadii missing a corner', () => {
    const result = z.safeParse(schema, {
      params: {
        magnetHoles: true,
        magnetDiameter: 6.5,
        magnetDepth: 2,
        paddingLeft: 0,
        paddingRight: 0,
        paddingFront: 0,
        paddingBack: 0,
        cornerRadii: { tl: 2, tr: 2, bl: 2 },
      },
    });
    expect(result.success).toBe(false);
  });
});

describe('bin item schemas match the commands', () => {
  const items = [{ id: 'i1', name: 'M3 screws', qty: 40 }];

  it('accepts items on bin.update and bin.add, so the registry never rejects a valid edit', () => {
    expect(
      getCommandSchema('bin.update')?.safeParse({ id: 'b1', updates: { items } }).success
    ).toBe(true);
    expect(getCommandSchema('bin.add')?.safeParse({ ...binPayload, items }).success).toBe(true);
  });

  it('rejects two items sharing an id on both', () => {
    const clash = [items[0], { id: 'i1', name: 'Nuts' }];
    expect(
      getCommandSchema('bin.update')?.safeParse({ id: 'b1', updates: { items: clash } }).success
    ).toBe(false);
    expect(getCommandSchema('bin.add')?.safeParse({ ...binPayload, items: clash }).success).toBe(
      false
    );
  });
});
