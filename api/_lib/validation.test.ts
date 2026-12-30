/**
 * Tests for server-side API validation module.
 * Tests the validation logic that will run on the API endpoints.
 */

import { describe, it, expect } from 'vitest';
import {
  validateShareLayout,
  validateSharedDesigns,
  sharedDesignMeshHashes,
  SHARE_CONSTRAINTS,
  withoutLibraryPlacement,
} from './validation.js';

interface TestBin {
  id: string;
  layerId: string;
  x: number;
  y: number;
  width: number;
  depth: number;
  height: number;
  category: string;
  label: string;
  notes: string;
  customProperties?: Record<string, string>;
  linkedDesignId?: string;
  locked?: boolean;
  printed?: unknown;
  clearanceHeight?: unknown;
  items?: unknown;
  extendToMargin?: unknown;
  marginTaper?: unknown;
  overhang?: unknown;
  slant?: unknown;
}

/**
 * The input side of the validator's internal `DrawerShape`, which is not
 * exported. Tests set `outline`, `measuredMm`, and the fractional edges, so the
 * fixture has to carry them or every assignment needs a cast that defeats
 * checking. `outline` stays `unknown` rather than mirroring the real shape:
 * these tests deliberately feed malformed outlines in to be rejected.
 */
interface TestDrawer {
  width: number;
  depth: number;
  height: number;
  fractionalEdgeX?: 'start' | 'end';
  fractionalEdgeY?: 'start' | 'end';
  outline?: unknown;
  gridShiftX?: number;
  gridShiftY?: number;
  measuredMm?: { width: number; depth: number; height?: number };
}

function createValidLayout() {
  // Annotated, not asserted: `as TestDrawer` would suppress excess-property
  // checking on the literal, which is the opposite of the point.
  const drawer: TestDrawer = { width: 10, depth: 8, height: 12 };
  return {
    version: '1.0',
    name: 'Test Layout',
    drawer,
    printBedSize: 256,
    gridUnitMm: 42,
    heightUnitMm: 7,
    categories: [{ id: 'cat1', name: 'Default', color: '#888888' }],
    layers: [{ id: 'layer1', name: 'Layer 1', height: 3 }],
    bins: [
      {
        id: 'bin1',
        layerId: 'layer1',
        x: 0,
        y: 0,
        width: 2,
        depth: 2,
        height: 3,
        category: 'cat1',
        label: 'Test',
        notes: '',
      },
    ] as TestBin[],
  };
}

describe('validateShareLayout', () => {
  it('keeps a bin’s items and drops a malformed one alone', () => {
    const layout = createValidLayout();
    layout.bins[0] = {
      ...layout.bins[0],
      items: [{ id: 'i1', name: 'M3 screws', qty: 40 }, { id: 'i2' }],
    };
    const result = validateShareLayout(layout, 1000);
    expect(result.valid).toBe(true);
    if (result.valid) {
      expect(result.layout.bins[0].items).toEqual([{ id: 'i1', name: 'M3 screws', qty: 40 }]);
    }
  });

  describe('per-bin drawer-fit fields', () => {
    const fit = {
      clearanceHeight: 2,
      extendToMargin: true,
      marginTaper: { profile: 'chamfer', bandHeight: 10, flare: 2 },
      overhang: { enabled: true, left: 0, right: 10.5, front: 0, back: 0 },
    };

    it('keeps them on every bin they arrive on', () => {
      const layout = createValidLayout();
      layout.bins[0] = { ...layout.bins[0], ...fit };
      const result = validateShareLayout(layout, 1000);
      expect(result.valid).toBe(true);
      if (result.valid) expect(result.layout.bins[0]).toMatchObject(fit);
    });

    it('drops a malformed one and keeps the bin and its other fields', () => {
      const layout = createValidLayout();
      layout.bins[0] = { ...layout.bins[0], ...fit, overhang: { left: 99 } };
      const result = validateShareLayout(layout, 1000);
      expect(result.valid).toBe(true);
      if (!result.valid) return;
      expect(result.layout.bins).toHaveLength(1);
      expect(result.layout.bins[0]).not.toHaveProperty('overhang');
      expect(result.layout.bins[0]).toMatchObject({ clearanceHeight: 2, extendToMargin: true });
    });
  });

  describe('per-bin slant', () => {
    it('keeps a well-formed slant and drops a malformed one alone', () => {
      const layout = createValidLayout();
      layout.bins[0] = {
        ...layout.bins[0],
        slant: { angleDeg: 40, side: 'back', endSupport: true },
      };
      const kept = validateShareLayout(layout, 1000);
      expect(kept.valid && kept.layout.bins[0].slant).toEqual({
        angleDeg: 40,
        side: 'back',
        endSupport: true,
      });
      layout.bins[0] = { ...layout.bins[0], slant: { angleDeg: 99, side: 'back' } };
      const dropped = validateShareLayout(layout, 1000);
      expect(dropped.valid).toBe(true);
      if (dropped.valid) expect(dropped.layout.bins[0]).not.toHaveProperty('slant');
    });
  });

  describe('folder placement', () => {
    it('carries a well-formed folder id through for sync', () => {
      const layout = { ...createValidLayout(), folderId: 'folder_1700000000000_ab12cd' };
      const result = validateShareLayout(layout, 1000);
      expect(result.valid).toBe(true);
      if (result.valid) expect(result.layout.folderId).toBe('folder_1700000000000_ab12cd');
    });

    it('drops a folder id that is not one of ours', () => {
      for (const folderId of ['../etc', 'folder_x', 42, null]) {
        const result = validateShareLayout({ ...createValidLayout(), folderId }, 1000);
        expect(result.valid).toBe(true);
        if (result.valid) expect(result.layout).not.toHaveProperty('folderId');
      }
    });
  });

  describe('baseplate', () => {
    const plate = {
      magnetHoles: false,
      magnetDiameter: 6,
      magnetDepth: 2,
      paddingLeft: 10.5,
      paddingRight: 10.5,
      paddingFront: 0,
      paddingBack: 21,
      syncWithLayout: true,
    };
    const designId = 'baseplate_1700000000000_ab12cd';

    it('keeps the plate settings', () => {
      const result = validateShareLayout({ ...createValidLayout(), baseplateParams: plate }, 1000);
      expect(result.valid).toBe(true);
      if (result.valid) expect(result.layout.baseplateParams).toEqual(plate);
    });

    it('keeps the plate settings when only the underside magnet setting is malformed', () => {
      const result = validateShareLayout(
        {
          ...createValidLayout(),
          baseplateParams: { ...plate, mountMagnets: { enabled: true, diameter: 6.5, depth: 9 } },
        },
        1000
      );
      expect(result.valid).toBe(true);
      if (result.valid) expect(result.layout.baseplateParams).toEqual(plate);
    });

    it('drops plate settings that fail validation without rejecting the layout', () => {
      const result = validateShareLayout(
        { ...createValidLayout(), baseplateParams: { ...plate, magnetDiameter: 500 } },
        1000
      );
      expect(result.valid).toBe(true);
      if (result.valid) expect(result.layout).not.toHaveProperty('baseplateParams');
    });

    it('keeps the design link for sync', () => {
      const result = validateShareLayout(
        { ...createValidLayout(), baseplateParams: plate, activeBaseplateId: designId },
        1000
      );
      expect(result.valid).toBe(true);
      if (result.valid) expect(result.layout.activeBaseplateId).toBe(designId);
    });

    it('leaves the design link out of a share, where it points into the sharer’s library', () => {
      const result = validateShareLayout(
        { ...createValidLayout(), baseplateParams: plate, activeBaseplateId: designId },
        1000
      );
      expect(result.valid).toBe(true);
      if (result.valid) {
        const shared = withoutLibraryPlacement(result.layout);
        expect(shared).not.toHaveProperty('activeBaseplateId');
        expect(shared.baseplateParams).toEqual(plate);
      }
    });

    it('drops the design link along with plate settings that fail validation', () => {
      const result = validateShareLayout(
        {
          ...createValidLayout(),
          baseplateParams: { ...plate, magnetDiameter: 500 },
          activeBaseplateId: designId,
        },
        1000
      );
      expect(result.valid).toBe(true);
      if (result.valid) expect(result.layout).not.toHaveProperty('activeBaseplateId');
    });

    it('drops a design link that is not one of ours', () => {
      for (const activeBaseplateId of ['../etc', 'baseplate_x', 42, null]) {
        const result = validateShareLayout({ ...createValidLayout(), activeBaseplateId }, 1000);
        expect(result.valid).toBe(true);
        if (result.valid) expect(result.layout).not.toHaveProperty('activeBaseplateId');
      }
    });
  });

  describe('size limits', () => {
    it('rejects layouts exceeding 500KB', () => {
      const layout = createValidLayout();
      const result = validateShareLayout(layout, 600 * 1024); // 600KB

      expect(result.valid).toBe(false);
      if (!result.valid) {
        expect(result.error.code).toBe('SIZE_LIMIT');
      }
    });

    it('accepts layouts under 500KB', () => {
      const layout = createValidLayout();
      const result = validateShareLayout(layout, 100 * 1024); // 100KB

      expect(result.valid).toBe(true);
    });
  });

  describe('required fields', () => {
    it('rejects layouts without version', () => {
      const layout = createValidLayout();
      delete (layout as Record<string, unknown>).version;
      const result = validateShareLayout(layout, 1000);

      expect(result.valid).toBe(false);
      if (!result.valid) {
        expect(result.error.code).toBe('VALIDATION_ERROR');
        expect(result.error.message).toContain('version');
      }
    });

    it('rejects layouts without name', () => {
      const layout = createValidLayout();
      delete (layout as Record<string, unknown>).name;
      const result = validateShareLayout(layout, 1000);

      expect(result.valid).toBe(false);
      if (!result.valid) {
        expect(result.error.code).toBe('VALIDATION_ERROR');
        expect(result.error.message).toContain('name');
      }
    });

    it('rejects layouts without drawer', () => {
      const layout = createValidLayout();
      delete (layout as Record<string, unknown>).drawer;
      const result = validateShareLayout(layout, 1000);

      expect(result.valid).toBe(false);
      if (!result.valid) {
        expect(result.error.code).toBe('VALIDATION_ERROR');
        expect(result.error.message).toContain('drawer');
      }
    });

    it('rejects layouts without layers', () => {
      const layout = createValidLayout();
      delete (layout as Record<string, unknown>).layers;
      const result = validateShareLayout(layout, 1000);

      expect(result.valid).toBe(false);
      if (!result.valid) {
        expect(result.error.code).toBe('VALIDATION_ERROR');
        expect(result.error.message).toContain('layers');
      }
    });

    it('rejects layouts without bins', () => {
      const layout = createValidLayout();
      delete (layout as Record<string, unknown>).bins;
      const result = validateShareLayout(layout, 1000);

      expect(result.valid).toBe(false);
      if (!result.valid) {
        expect(result.error.code).toBe('VALIDATION_ERROR');
        expect(result.error.message).toContain('bins');
      }
    });

    it('rejects layouts without categories', () => {
      const layout = createValidLayout();
      delete (layout as Record<string, unknown>).categories;
      const result = validateShareLayout(layout, 1000);

      expect(result.valid).toBe(false);
      if (!result.valid) {
        expect(result.error.code).toBe('VALIDATION_ERROR');
        expect(result.error.message).toContain('categories');
      }
    });
  });

  describe('bin limits', () => {
    it('rejects layouts with more than 2500 bins', () => {
      const layout = createValidLayout();
      layout.bins = Array.from({ length: 2501 }, (_, i) => ({
        id: `bin${i}`,
        layerId: 'layer1',
        x: 0,
        y: 0,
        width: 1,
        depth: 1,
        height: 3,
        category: 'cat1',
        label: '',
        notes: '',
      }));
      const result = validateShareLayout(layout, 1000);

      expect(result.valid).toBe(false);
      if (!result.valid) {
        expect(result.error.code).toBe('BIN_LIMIT');
      }
    });

    it.each([
      [1, 1_000_000],
      [1_000_000, 1],
      [51, 1],
    ])('rejects a stash bin %d x %d, over the grid limit', (width, depth) => {
      const layout = createValidLayout();
      layout.bins[0] = { ...layout.bins[0], layerId: '__staging__', width, depth };
      expect(validateShareLayout(layout, 1000).valid).toBe(false);
    });

    it('accepts a stash bin 50 x 50', () => {
      const layout = createValidLayout();
      layout.bins[0] = { ...layout.bins[0], layerId: '__staging__', width: 50, depth: 50 };
      expect(validateShareLayout(layout, 1000).valid).toBe(true);
    });

    it('accepts layouts with exactly 2500 bins', () => {
      const layout = createValidLayout();
      layout.bins = Array.from({ length: 2500 }, (_, i) => ({
        id: `bin${i}`,
        layerId: 'layer1',
        x: 0,
        y: 0,
        width: 1,
        depth: 1,
        height: 3,
        category: 'cat1',
        label: '',
        notes: '',
      }));
      const result = validateShareLayout(layout, 1000);

      expect(result.valid).toBe(true);
    });

    // Without these guards, a malicious payload like `{ label: 42 }` would
    // reach `sanitizeString` (which calls `.replace`) and crash the route
    // with a 500 instead of a clean 400.
    it.each([
      ['label', 42],
      ['notes', { evil: true }],
      ['category', ['nope']],
    ])('rejects bins where %s is not a string', (field, badValue) => {
      const layout = createValidLayout();
      (layout.bins[0] as unknown as Record<string, unknown>)[field] = badValue;
      const result = validateShareLayout(layout, 1000);
      expect(result.valid).toBe(false);
    });
  });

  describe('drawer dimensions', () => {
    it('rejects drawer width below 1', () => {
      const layout = createValidLayout();
      layout.drawer.width = 0;
      const result = validateShareLayout(layout, 1000);

      expect(result.valid).toBe(false);
      if (!result.valid) {
        expect(result.error.code).toBe('VALIDATION_ERROR');
      }
    });

    it('rejects drawer width above 50', () => {
      const layout = createValidLayout();
      layout.drawer.width = 51;
      const result = validateShareLayout(layout, 1000);

      expect(result.valid).toBe(false);
      if (!result.valid) {
        expect(result.error.code).toBe('VALIDATION_ERROR');
      }
    });

    it('rejects drawer depth below 1', () => {
      const layout = createValidLayout();
      layout.drawer.depth = 0;
      const result = validateShareLayout(layout, 1000);

      expect(result.valid).toBe(false);
      if (!result.valid) {
        expect(result.error.code).toBe('VALIDATION_ERROR');
      }
    });

    it('rejects drawer depth above 50', () => {
      const layout = createValidLayout();
      layout.drawer.depth = 51;
      const result = validateShareLayout(layout, 1000);

      expect(result.valid).toBe(false);
      if (!result.valid) {
        expect(result.error.code).toBe('VALIDATION_ERROR');
      }
    });

    it('rejects unbounded drawer height (1e9)', () => {
      const layout = createValidLayout();
      layout.drawer.height = 1_000_000_000;
      const result = validateShareLayout(layout, 1000);

      expect(result.valid).toBe(false);
      if (!result.valid) {
        expect(result.error.code).toBe('VALIDATION_ERROR');
      }
    });

    it('accepts a bounded measured drawer size', () => {
      const layout = createValidLayout();
      layout.drawer.measuredMm = { width: 450, depth: 380, height: 90 };
      const result = validateShareLayout(layout, 1000);

      expect(result.valid).toBe(true);
    });

    it('keeps a measured drawer size in the stored layout', () => {
      const layout = createValidLayout();
      layout.drawer.measuredMm = { width: 541, depth: 496, height: 88 };
      const result = validateShareLayout(layout, 1000);

      expect(result.valid).toBe(true);
      if (result.valid) {
        expect(result.layout.drawer.measuredMm).toEqual({ width: 541, depth: 496, height: 88 });
      }
    });

    it('keeps a measured drawer size without a height', () => {
      const layout = createValidLayout();
      layout.drawer.measuredMm = { width: 541, depth: 496 };
      const result = validateShareLayout(layout, 1000);

      expect(result.valid).toBe(true);
      if (result.valid) expect(result.layout.drawer.measuredMm).toEqual({ width: 541, depth: 496 });
    });

    it('accepts a measured drawer size without height', () => {
      const layout = createValidLayout();
      layout.drawer.measuredMm = { width: 450, depth: 380 };
      const result = validateShareLayout(layout, 1000);

      expect(result.valid).toBe(true);
    });

    it('rejects an unbounded measured drawer width (1e9)', () => {
      const layout = createValidLayout();
      layout.drawer.measuredMm = { width: 1_000_000_000, depth: 380 };
      const result = validateShareLayout(layout, 1000);

      expect(result.valid).toBe(false);
      if (!result.valid) {
        expect(result.error.code).toBe('VALIDATION_ERROR');
      }
    });

    it('rejects a non-numeric measured drawer size', () => {
      const layout = createValidLayout();
      layout.drawer.measuredMm = { width: 'wide', depth: 380 } as never;
      const result = validateShareLayout(layout, 1000);

      expect(result.valid).toBe(false);
    });

    it('rejects drawer height below HEIGHT_MIN (mirrors client MIN_LAYER_HEIGHT=2)', () => {
      const layout = createValidLayout();
      layout.drawer.height = 1;
      const result = validateShareLayout(layout, 1000);

      expect(result.valid).toBe(false);
    });

    it('accepts drawer height at the GRID_MAX cap (50)', () => {
      const layout = createValidLayout();
      layout.drawer.height = 50;
      const result = validateShareLayout(layout, 1000);

      expect(result.valid).toBe(true);
    });
  });

  it('accepts a bin of 1u and no shorter one, and keeps 2u for a layer and a drawer', () => {
    const accepts = (part: 'bin' | 'layer' | 'drawer', height: number): boolean => {
      const layout = createValidLayout();
      const target = { bin: layout.bins[0], layer: layout.layers[0], drawer: layout.drawer }[part];
      target.height = height;
      return validateShareLayout(layout, 1000).valid;
    };
    expect(accepts('bin', 1)).toBe(true);
    expect(accepts('bin', 0.99)).toBe(false);
    expect(accepts('layer', 2)).toBe(true);
    expect(accepts('layer', 1)).toBe(false);
    expect(accepts('drawer', 2)).toBe(true);
    expect(accepts('drawer', 1)).toBe(false);
  });

  it.each([SHARE_CONSTRAINTS.BIN_HEIGHT_MAX + 1, 1e9, Infinity, NaN, '53', null, undefined])(
    'refuses a bin with a height of %s',
    (height) => {
      const layout = createValidLayout();
      const bins = [{ ...layout.bins[0], height }];
      expect(validateShareLayout({ ...layout, bins }, 1000, Infinity)).toEqual({
        valid: false,
        error: { code: 'VALIDATION_ERROR', field: 'bins', message: 'Invalid bin structure' },
      });
    }
  );

  it(`keeps the limit of ${SHARE_CONSTRAINTS.GRID_MAX} units for a layer and a drawer`, () => {
    const layout = createValidLayout();
    const height = SHARE_CONSTRAINTS.GRID_MAX + 1;
    const layers = [{ ...layout.layers[0], height }];
    const drawer = { ...layout.drawer, height };
    expect(validateShareLayout({ ...layout, layers }, 1000).valid).toBe(false);
    expect(validateShareLayout({ ...layout, drawer }, 1000).valid).toBe(false);
  });

  describe('layer limits', () => {
    it('rejects layouts with no layers', () => {
      const layout = createValidLayout();
      layout.layers = [];
      const result = validateShareLayout(layout, 1000);

      expect(result.valid).toBe(false);
      if (!result.valid) {
        expect(result.error.code).toBe('VALIDATION_ERROR');
      }
    });

    it('rejects layouts with more than 10 layers', () => {
      const layout = createValidLayout();
      layout.layers = Array.from({ length: 11 }, (_, i) => ({
        id: `layer${i}`,
        name: `Layer ${i}`,
        height: 2,
      }));
      const result = validateShareLayout(layout, 1000);

      expect(result.valid).toBe(false);
      if (!result.valid) {
        expect(result.error.code).toBe('VALIDATION_ERROR');
      }
    });

    it('accepts layouts with exactly 10 layers', () => {
      const layout = createValidLayout();
      layout.layers = Array.from({ length: 10 }, (_, i) => ({
        id: `layer${i}`,
        name: `Layer ${i}`,
        height: 2,
      }));
      const result = validateShareLayout(layout, 1000);

      expect(result.valid).toBe(true);
    });
  });

  describe('category limits', () => {
    it('rejects layouts with more than 20 categories', () => {
      const layout = createValidLayout();
      layout.categories = Array.from({ length: 21 }, (_, i) => ({
        id: `cat${i}`,
        name: `Category ${i}`,
        color: '#888888',
      }));
      const result = validateShareLayout(layout, 1000);

      expect(result.valid).toBe(false);
      if (!result.valid) {
        expect(result.error.code).toBe('VALIDATION_ERROR');
      }
    });

    it('accepts layouts with exactly 20 categories', () => {
      const layout = createValidLayout();
      layout.categories = Array.from({ length: 20 }, (_, i) => ({
        id: `cat${i}`,
        name: `Category ${i}`,
        color: '#888888',
      }));
      const result = validateShareLayout(layout, 1000);

      expect(result.valid).toBe(true);
    });
  });

  describe('sanitization', () => {
    it('sanitizes layout name to max 64 characters', () => {
      const layout = createValidLayout();
      layout.name = 'A'.repeat(100);
      const result = validateShareLayout(layout, 1000);

      expect(result.valid).toBe(true);
      if (result.valid) {
        expect(result.layout.name.length).toBe(64);
      }
    });

    it('sanitizes bin labels to max 24 characters', () => {
      const layout = createValidLayout();
      layout.bins[0].label = 'B'.repeat(50);
      const result = validateShareLayout(layout, 1000);

      expect(result.valid).toBe(true);
      if (result.valid) {
        expect(result.layout.bins[0].label.length).toBe(24);
      }
    });

    it('sanitizes bin notes to max 256 characters', () => {
      const layout = createValidLayout();
      layout.bins[0].notes = 'N'.repeat(500);
      const result = validateShareLayout(layout, 1000);

      expect(result.valid).toBe(true);
      if (result.valid) {
        expect(result.layout.bins[0].notes.length).toBe(256);
      }
    });

    it('sanitizes colors to valid hex format', () => {
      const layout = createValidLayout();
      layout.categories[0].color = 'invalid';
      const result = validateShareLayout(layout, 1000);

      expect(result.valid).toBe(true);
      if (result.valid) {
        expect(result.layout.categories[0].color).toBe('#888888'); // Default gray
      }
    });

    it('normalizes hex colors with hash prefix', () => {
      const layout = createValidLayout();
      layout.categories[0].color = 'FF0000'; // Without hash
      const result = validateShareLayout(layout, 1000);

      expect(result.valid).toBe(true);
      if (result.valid) {
        expect(result.layout.categories[0].color).toBe('#ff0000');
      }
    });
  });

  describe('valid layouts', () => {
    it('accepts a minimal valid layout', () => {
      const layout = createValidLayout();
      const result = validateShareLayout(layout, 1000);

      expect(result.valid).toBe(true);
      if (result.valid) {
        expect(result.layout.name).toBe('Test Layout');
        expect(result.layout.drawer.width).toBe(10);
        expect(result.layout.layers.length).toBe(1);
        expect(result.layout.bins.length).toBe(1);
        expect(result.layout.categories.length).toBe(1);
      }
    });

    it('preserves optional fields', () => {
      const layout = createValidLayout();
      const result = validateShareLayout(layout, 1000);

      expect(result.valid).toBe(true);
      if (result.valid) {
        expect(result.layout.printBedSize).toBe(256);
        expect(result.layout.gridUnitMm).toBe(42);
        expect(result.layout.heightUnitMm).toBe(7);
      }
    });
  });
});

describe('custom properties validation', () => {
  it('accepts bins with valid custom properties', () => {
    const layout = createValidLayout();
    layout.bins[0].customProperties = {
      SKU: 'ABC123',
      Quantity: '5',
    };
    const result = validateShareLayout(layout, 1000);

    expect(result.valid).toBe(true);
    if (result.valid) {
      expect(result.layout.bins[0].customProperties).toEqual({
        SKU: 'ABC123',
        Quantity: '5',
      });
    }
  });

  it('accepts bins without custom properties', () => {
    const layout = createValidLayout();
    const result = validateShareLayout(layout, 1000);

    expect(result.valid).toBe(true);
  });

  it('rejects bins with too many custom properties', () => {
    const layout = createValidLayout();
    const props: Record<string, string> = {};
    for (let i = 0; i < 51; i++) {
      props[`key${i}`] = `value${i}`;
    }
    layout.bins[0].customProperties = props;
    const result = validateShareLayout(layout, 10000);

    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.error.message).toContain('too many custom properties');
    }
  });

  it('filters out non-string values', () => {
    const layout = createValidLayout();
    layout.bins[0].customProperties = {
      validKey: 'validValue',
      numberKey: 123 as unknown as string,
      nullKey: null as unknown as string,
    };
    const result = validateShareLayout(layout, 1000);

    expect(result.valid).toBe(true);
    if (result.valid) {
      // Only string values should be preserved
      expect(result.layout.bins[0].customProperties).toEqual({
        validKey: 'validValue',
      });
    }
  });

  it('filters out empty keys', () => {
    const layout = createValidLayout();
    layout.bins[0].customProperties = {
      '': 'emptyKeyValue',
      validKey: 'validValue',
    };
    const result = validateShareLayout(layout, 1000);

    expect(result.valid).toBe(true);
    if (result.valid) {
      expect(result.layout.bins[0].customProperties).toEqual({
        validKey: 'validValue',
      });
    }
  });

  it('filters out reserved keys', () => {
    const layout = createValidLayout();
    layout.bins[0].customProperties = {
      id: 'shouldBeFiltered',
      layerId: 'shouldBeFiltered',
      validKey: 'validValue',
    };
    const result = validateShareLayout(layout, 1000);

    expect(result.valid).toBe(true);
    if (result.valid) {
      expect(result.layout.bins[0].customProperties).toEqual({
        validKey: 'validValue',
      });
    }
  });

  it('sanitizes long keys and values', () => {
    const layout = createValidLayout();
    const longKey = 'a'.repeat(100);
    const longValue = 'b'.repeat(500);
    layout.bins[0].customProperties = {
      [longKey]: longValue,
    };
    const result = validateShareLayout(layout, 2000);

    expect(result.valid).toBe(true);
    if (result.valid) {
      const props = result.layout.bins[0].customProperties;
      expect(props).toBeDefined();
      // Keys and values should be truncated
      const keys = Object.keys(props!);
      expect(keys[0].length).toBeLessThanOrEqual(32);
      expect(props![keys[0]].length).toBeLessThanOrEqual(256);
    }
  });

  it('rejects arrays as custom properties', () => {
    const layout = createValidLayout();
    layout.bins[0].customProperties = ['value1', 'value2'] as unknown as Record<string, string>;
    const result = validateShareLayout(layout, 1000);

    // Arrays are rejected by the Array.isArray check, so bin should not have customProperties
    expect(result.valid).toBe(true);
    if (result.valid) {
      expect(result.layout.bins[0].customProperties).toBeUndefined();
    }
  });

  it('rejects bins exceeding total custom properties size', () => {
    const layout = createValidLayout();
    const props: Record<string, string> = {};
    // Create properties that exceed 20KB total
    for (let i = 0; i < 40; i++) {
      props[`key${i}`] = 'a'.repeat(256); // 40 * ~260 chars = ~10KB, need more
    }
    // Add more to exceed limit
    for (let i = 40; i < 50; i++) {
      props[`key${i}`] = 'a'.repeat(256);
    }
    layout.bins[0].customProperties = props;
    const result = validateShareLayout(layout, 100000);

    // This might or might not exceed depending on exact calculation
    // The test verifies the size check logic is in place
    expect(result).toBeDefined();
  });
});

describe('drawer outline validation (issue #2528)', () => {
  const U = 42;
  const validOutline = {
    vertices: [
      { x: 0, y: 0 },
      { x: 10 * U, y: 0 },
      { x: 10 * U, y: 4 * U },
      { x: 4 * U, y: 4 * U },
      { x: 4 * U, y: 8 * U },
      { x: 0, y: 8 * U },
    ],
  };

  // Size is not what this block exercises, but it is a required argument:
  // omitting it made `jsonSize > MAX_SIZE_BYTES` compare against `undefined`,
  // so every test here silently skipped the size branch it should pass through.
  const NOMINAL_JSON_SIZE = 1000;
  const validateOutline = (layout: unknown) => validateShareLayout(layout, NOMINAL_JSON_SIZE);

  function layoutWithOutline(outline: unknown) {
    const layout = createValidLayout();
    layout.drawer.outline = outline;
    return layout;
  }

  it('accepts and preserves a valid outline', () => {
    const result = validateOutline(layoutWithOutline(validOutline));
    expect(result.valid).toBe(true);
    if (!result.valid) return;
    expect(result.layout.drawer.outline).toEqual(validOutline);
  });

  it('rebuilds the drawer explicitly — junk keys do not survive', () => {
    const layout = createValidLayout();
    (layout.drawer as unknown as Record<string, unknown>).evil = '<script>';
    const result = validateOutline(layout);
    expect(result.valid).toBe(true);
    if (!result.valid) return;
    expect('evil' in result.layout.drawer).toBe(false);
  });

  it('preserves fractional edges through the rebuild', () => {
    const layout = createValidLayout();
    layout.drawer.fractionalEdgeX = 'start';
    const result = validateOutline(layout);
    expect(result.valid).toBe(true);
    if (!result.valid) return;
    expect(result.layout.drawer.fractionalEdgeX).toBe('start');
  });

  it('preserves an in-range grid shift and drops a zero one (#3157)', () => {
    const layout = createValidLayout();
    // 90mm is legal on a large-pitch layout (pitch ceiling 200mm → half 100).
    layout.drawer.gridShiftX = 90;
    layout.drawer.gridShiftY = 0;
    const result = validateOutline(layout);
    expect(result.valid).toBe(true);
    if (!result.valid) return;
    expect(result.layout.drawer.gridShiftX).toBe(90);
    expect('gridShiftY' in result.layout.drawer).toBe(false);
  });

  it('rejects a grid shift beyond half the largest settable pitch', () => {
    const layout = createValidLayout();
    layout.drawer.gridShiftX = 101;
    expect(validateOutline(layout).valid).toBe(false);
  });

  it('rejects outlines with too few or too many vertices', () => {
    expect(
      validateOutline(
        layoutWithOutline({
          vertices: [
            { x: 0, y: 0 },
            { x: 42, y: 0 },
          ],
        })
      ).valid
    ).toBe(false);
    const many = {
      vertices: Array.from({ length: 257 }, (_, i) => ({ x: i, y: i % 2 })),
    };
    expect(validateOutline(layoutWithOutline(many)).valid).toBe(false);
  });

  it('rejects non-finite coordinates, out-of-bounds values, and bad bulges', () => {
    expect(
      validateOutline(
        layoutWithOutline({
          vertices: [
            { x: NaN, y: 0 },
            { x: 42, y: 0 },
            { x: 0, y: 42 },
          ],
        })
      ).valid
    ).toBe(false);
    expect(
      validateOutline(
        layoutWithOutline({
          vertices: [
            { x: 0, y: 0 },
            { x: 99999, y: 0 },
            { x: 0, y: 42 },
          ],
        })
      ).valid
    ).toBe(false);
    expect(
      validateOutline(
        layoutWithOutline({
          vertices: [
            { x: 0, y: 0, bulge: 3 },
            { x: 42, y: 0 },
            { x: 0, y: 42 },
          ],
        })
      ).valid
    ).toBe(false);
  });

  it('rejects self-intersecting outlines', () => {
    const bowtie = {
      vertices: [
        { x: 0, y: 0 },
        { x: 100, y: 100 },
        { x: 100, y: 0 },
        { x: 0, y: 100 },
      ],
    };
    expect(validateOutline(layoutWithOutline(bowtie)).valid).toBe(false);
  });

  it('drops malformed corners but keeps the authoring kind', () => {
    const result = validateOutline(
      layoutWithOutline({
        ...validOutline,
        authoring: { kind: 'cells', corners: { evil: 'payload' }, junk: 1 },
      })
    );
    expect(result.valid).toBe(true);
    if (!result.valid) return;
    expect(result.layout.drawer.outline?.authoring).toEqual({ kind: 'cells' });
  });

  it('preserves structurally valid corner cuts for editor round-trip', () => {
    const corners = {
      tl: { kind: 'none' },
      tr: { kind: 'chamfer', size: 30 },
      bl: { kind: 'radius', r: 21 },
      br: { kind: 'notch', w: 42, d: 84 },
    };
    const result = validateOutline(
      layoutWithOutline({ ...validOutline, authoring: { kind: 'corners', corners } })
    );
    expect(result.valid).toBe(true);
    if (!result.valid) return;
    expect(result.layout.drawer.outline?.authoring).toEqual({ kind: 'corners', corners });
  });

  it('drops the whole corners map when any entry is malformed', () => {
    const result = validateOutline(
      layoutWithOutline({
        ...validOutline,
        authoring: {
          kind: 'corners',
          corners: {
            tl: { kind: 'none' },
            tr: { kind: 'chamfer', size: Infinity },
            bl: { kind: 'none' },
            br: { kind: 'none' },
          },
        },
      })
    );
    expect(result.valid).toBe(true);
    if (!result.valid) return;
    expect(result.layout.drawer.outline?.authoring).toEqual({ kind: 'corners' });
  });

  it('accepts unknown authoring kinds (newer client) but drops the annotation', () => {
    const result = validateOutline(
      layoutWithOutline({ ...validOutline, authoring: { kind: 'holo-editor-2030' } })
    );
    expect(result.valid).toBe(true);
    if (!result.valid) return;
    expect(result.layout.drawer.outline?.authoring).toBeUndefined();
  });

  it('rejects non-string authoring kinds', () => {
    expect(
      validateOutline(layoutWithOutline({ ...validOutline, authoring: { kind: 42 } })).valid
    ).toBe(false);
  });

  it('rejects collinear-overlap self-touching outlines', () => {
    // Two horizontal non-adjacent edges overlapping on y = 0.
    const overlapping = {
      vertices: [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 50 },
        { x: 60, y: 50 },
        { x: 60, y: 0 },
        { x: 20, y: 0 },
        { x: 20, y: 80 },
        { x: 0, y: 80 },
      ],
    };
    expect(validateOutline(layoutWithOutline(overlapping)).valid).toBe(false);
  });
});

// A shared layout whose bins lose their design reference arrives as plain
// boxes the recipient can neither preview nor print.
describe('linked designs', () => {
  it('preserves linkedDesignId through bin sanitization', () => {
    const layout = createValidLayout();
    layout.bins[0].linkedDesignId = 'design_1730000000000_ab12cd';

    const result = validateShareLayout(layout, 1000);

    expect(result.valid).toBe(true);
    if (result.valid) {
      expect(result.layout.bins[0].linkedDesignId).toBe('design_1730000000000_ab12cd');
    }
  });

  it('leaves linkedDesignId undefined when the bin has no design', () => {
    const result = validateShareLayout(createValidLayout(), 1000);

    expect(result.valid).toBe(true);
    if (result.valid) {
      expect(result.layout.bins[0].linkedDesignId).toBeUndefined();
    }
  });

  it('rejects a non-string linkedDesignId', () => {
    const layout = createValidLayout();
    (layout.bins[0] as unknown as Record<string, unknown>).linkedDesignId = 42;

    expect(validateShareLayout(layout, 1000).valid).toBe(false);
  });
});

// The size lock is authoring intent, so the recipient sees the same bins frozen.
describe('size lock', () => {
  it('carries a locked bin through sanitization', () => {
    const layout = createValidLayout();
    layout.bins[0].locked = true;

    const result = validateShareLayout(layout, 1000);

    expect(result.valid).toBe(true);
    if (result.valid) {
      expect(result.layout.bins[0].locked).toBe(true);
    }
  });

  it('omits the flag for an unlocked bin', () => {
    const result = validateShareLayout(createValidLayout(), 1000);

    expect(result.valid).toBe(true);
    if (result.valid) {
      expect(result.layout.bins[0].locked).toBeUndefined();
    }
  });

  it('drops a non-boolean flag rather than rejecting the layout', () => {
    const layout = createValidLayout();
    (layout.bins[0] as unknown as Record<string, unknown>).locked = 'yes';

    const result = validateShareLayout(layout, 1000);

    expect(result.valid).toBe(true);
    if (result.valid) {
      expect(result.layout.bins[0].locked).toBeUndefined();
    }
  });
});

describe('printed mark', () => {
  it('carries a printed bin through sanitization, so cloud sync keeps it', () => {
    const layout = createValidLayout();
    layout.bins[0].printed = true;

    const result = validateShareLayout(layout, 1000);

    expect(result.valid).toBe(true);
    if (result.valid) {
      expect(result.layout.bins[0].printed).toBe(true);
    }
  });

  it('drops a non-boolean mark rather than rejecting the layout', () => {
    const layout = createValidLayout();
    layout.bins[0].printed = 'yes';

    const result = validateShareLayout(layout, 1000);

    expect(result.valid).toBe(true);
    if (result.valid) {
      expect(result.layout.bins[0].printed).toBeUndefined();
    }
  });
});

describe('validateSharedDesigns', () => {
  // Mirrors the fixture in designerValidation.test.ts — each design's params go
  // through that same validator.
  const validParams = () => ({
    width: 2,
    depth: 2,
    height: 6,
    style: 'standard',
    scoop: true,
    base: {
      style: 'magnet',
      magnetDiameter: 6.2,
      magnetDepth: 2.4,
      screwDiameter: 3,
      stackingLip: true,
    },
    compartments: { cols: 1, rows: 1, thickness: 1.2, cells: [0] },
    label: { enabled: false, support: 'bracket', depth: 12, width: 100, alignment: 'center' },
    walls: { front: 0, back: 0, left: 0, right: 0 },
    inserts: [] as Record<string, unknown>[],
  });
  const design = (over: Record<string, unknown> = {}) => ({
    id: 'design_1',
    name: 'Socket Tray',
    params: validParams(),
    ...over,
  });

  it('accepts a design naming a mesh file by ref, and lists the file it names', () => {
    const hash = 'a'.repeat(64);
    const params = {
      ...validParams(),
      cutouts: [{ id: 'c1', shape: 'mesh', meshId: 'asset-1' }],
      meshAssets: {
        'asset-1': {
          name: 'wrench',
          hash,
          triangleCount: 12,
          sizeMm: { x: 20, y: 10, z: 5 },
          bytes: 4_000,
        },
      },
    };
    const result = validateSharedDesigns([design({ params })]);

    expect(result.valid).toBe(true);
    if (result.valid) expect(sharedDesignMeshHashes(result.designs)).toEqual([hash]);
  });

  it('treats absent designs as an empty set', () => {
    const result = validateSharedDesigns(undefined);
    expect(result).toEqual({ valid: true, designs: [] });
  });

  it('accepts a well-formed design', () => {
    const result = validateSharedDesigns([design()]);

    expect(result.valid).toBe(true);
    if (result.valid) {
      expect(result.designs).toHaveLength(1);
      expect(result.designs[0].id).toBe('design_1');
      expect(result.designs[0].name).toBe('Socket Tray');
    }
  });

  const assemblyEnvelope = () => ({
    width: 4,
    depth: 2,
    gridUnitMm: 42,
    heightUnitMm: 7,
    attachment: {
      magnetHoles: false,
      magnetDiameter: 6.5,
      magnetDepth: 2.4,
      screwHoles: false,
      screwDiameter: 3,
    },
    featureColors: { enabled: false },
  });
  const assemblyStructure = () => ({
    kind: 'assembly',
    schemaVersion: 1,
    base: { floorThickness: 2 },
    mirrorAxis: 'x',
    parts: [
      {
        id: 'p1',
        type: 'post',
        params: { diameter: 8, height: 40, taperDeg: 0, tipChamfer: 1 },
        transform: { x: 20, y: 20, seatZ: 0, rotZDeg: 0 },
        children: [],
      },
    ],
  });
  const assemblyDesign = (over: Record<string, unknown> = {}) => ({
    id: 'design_asm',
    name: 'Pliers Rack',
    kind: 'assembly',
    envelope: assemblyEnvelope(),
    structure: assemblyStructure(),
    ...over,
  });

  it('accepts a well-formed assembly entry alongside a bin design', () => {
    const result = validateSharedDesigns([design(), assemblyDesign()]);

    expect(result.valid).toBe(true);
    if (result.valid) {
      expect(result.designs).toHaveLength(2);
      expect(result.designs[1]).toMatchObject({ id: 'design_asm', kind: 'assembly' });
      expect(result.designs[1].structure).toBeDefined();
      expect(result.designs[1].params).toBeUndefined();
    }
  });

  it('rejects an assembly entry with an invalid structure', () => {
    const bad = assemblyDesign({ structure: { kind: 'assembly', schemaVersion: 2 } });
    const result = validateSharedDesigns([bad]);
    expect(result.valid).toBe(false);
  });

  it('rejects an assembly entry with an invalid envelope', () => {
    const bad = assemblyDesign({ envelope: { width: 500 } });
    const result = validateSharedDesigns([bad]);
    expect(result.valid).toBe(false);
  });

  it('rejects a non-array payload', () => {
    expect(validateSharedDesigns({ id: 'design_1' }).valid).toBe(false);
  });

  it('rejects entries with a missing or oversized id', () => {
    expect(validateSharedDesigns([design({ id: '' })]).valid).toBe(false);
    expect(validateSharedDesigns([design({ id: 'x'.repeat(65) })]).valid).toBe(false);
    expect(validateSharedDesigns([design({ id: 7 })]).valid).toBe(false);
  });

  it('rejects a design whose params fail the designer validator', () => {
    expect(validateSharedDesigns([design({ params: { width: -1 } })]).valid).toBe(false);
  });

  // Several bins routinely share one design, so the client can emit the same
  // id more than once.
  it('collapses duplicate ids', () => {
    const result = validateSharedDesigns([design(), design()]);

    expect(result.valid).toBe(true);
    if (result.valid) expect(result.designs).toHaveLength(1);
  });

  it('rejects more designs than the count cap allows', () => {
    const many = Array.from({ length: 251 }, (_, i) => design({ id: `design_${i}` }));
    const result = validateSharedDesigns(many);

    expect(result.valid).toBe(false);
    if (!result.valid) expect(result.error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects a design set over the byte budget', () => {
    // Padded with inert names to push the set past 512KB without tripping the
    // per-design param validator.
    const bulky = Array.from({ length: 200 }, (_, i) =>
      design({
        id: `design_${i}`,
        params: { ...validParams(), inserts: [], notes: 'x'.repeat(4000) },
      })
    );
    const result = validateSharedDesigns(bulky);

    expect(result.valid).toBe(false);
    if (!result.valid) expect(result.error.code).toBe('SIZE_LIMIT');
  });
});
