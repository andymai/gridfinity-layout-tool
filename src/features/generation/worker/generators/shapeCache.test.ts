import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  socketCacheKey,
  setLastSolid,
  getLastSolid,
  setPatternTemplateCache,
  getPatternTemplateCache,
  setFeatureCache,
  clearAllCaches,
  getAllShapeCacheStats,
  resetAllShapeCacheStats,
} from './shapeCache';
import type { Shape3D } from 'brepjs';

/** Create a mock Shape3D with a trackable delete() method. */
function mockShape(): Shape3D & { delete: ReturnType<typeof vi.fn> } {
  return { delete: vi.fn() } as unknown as Shape3D & { delete: ReturnType<typeof vi.fn> };
}

describe('socketCacheKey', () => {
  it('produces deterministic versioned key from parameters', () => {
    const key = socketCacheKey(2, 2, true, false, 3.1, 2.0, 1.5, false, false, '');
    expect(key).toBe('v2|2|2|42|true|false|3.1|2|1.5|false|false|rect');
  });

  it('appends a segment only for corner-only holes', () => {
    const args = [2, 2, true, false, 3.1, 2.0, 1.5, false, false, ''] as const;
    const every = socketCacheKey(...args);
    const corners = socketCacheKey(
      ...args,
      undefined,
      undefined,
      'end',
      'end',
      undefined,
      '',
      undefined,
      true
    );
    expect(every).toBe('v2|2|2|42|true|false|3.1|2|1.5|false|false|rect');
    expect(corners).toBe(`${every}|corners`);
  });

  it('differs when magnet flag changes', () => {
    const a = socketCacheKey(1, 1, true, false, 3.1, 2.0, 1.5, false, false, '');
    const b = socketCacheKey(1, 1, false, false, 3.1, 2.0, 1.5, false, false, '');
    expect(a).not.toBe(b);
  });

  it('differs when halfSockets changes', () => {
    const a = socketCacheKey(2, 2, false, false, 3.1, 2.0, 1.5, false, false, '');
    const b = socketCacheKey(2, 2, false, false, 3.1, 2.0, 1.5, false, true, '');
    expect(a).not.toBe(b);
  });

  it('differs when forExport changes', () => {
    const a = socketCacheKey(2, 2, false, false, 3.1, 2.0, 1.5, false, false, '');
    const b = socketCacheKey(2, 2, false, false, 3.1, 2.0, 1.5, true, false, '');
    expect(a).not.toBe(b);
  });

  it('differs when grid dimensions change', () => {
    const a = socketCacheKey(1, 2, false, false, 3.1, 2.0, 1.5, false, false, '');
    const b = socketCacheKey(2, 2, false, false, 3.1, 2.0, 1.5, false, false, '');
    expect(a).not.toBe(b);
  });

  it('differs when magnet radius changes', () => {
    const a = socketCacheKey(1, 1, true, false, 3.0, 2.0, 1.5, false, false, '');
    const b = socketCacheKey(1, 1, true, false, 3.2, 2.0, 1.5, false, false, '');
    expect(a).not.toBe(b);
  });

  it('gives each 0.05mm magnet diameter step its own key', () => {
    const keys = [6.35, 6.4, 6.45, 6.5, 6.55].map((diameter) =>
      socketCacheKey(1, 1, true, false, diameter / 2, 2.0, 1.5, false, false, '')
    );
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('differs when gridUnitMm changes', () => {
    const a = socketCacheKey(2, 2, false, false, 3.1, 2.0, 1.5, false, false, '', 42);
    const b = socketCacheKey(2, 2, false, false, 3.1, 2.0, 1.5, false, false, '', 50);
    expect(a).not.toBe(b);
  });

  it('default fractional edge ("end") leaves the key unchanged', () => {
    // Positional args: ..., gridUnitMm, maskHash, fractionalEdgeX, fractionalEdgeY
    const withDefault = socketCacheKey(2.5, 2, false, false, 3.1, 2.0, 1.5, false, false, '');
    const explicitEnd = socketCacheKey(
      2.5,
      2,
      false,
      false,
      3.1,
      2.0,
      1.5,
      false,
      false,
      '',
      undefined,
      undefined,
      'end',
      'end'
    );
    expect(explicitEnd).toBe(withDefault);
  });

  it('differs when the fractional edge changes', () => {
    const end = socketCacheKey(2.5, 2, false, false, 3.1, 2.0, 1.5, false, false, '');
    const startX = socketCacheKey(
      2.5,
      2,
      false,
      false,
      3.1,
      2.0,
      1.5,
      false,
      false,
      '',
      undefined,
      undefined,
      'start',
      'end'
    );
    const startY = socketCacheKey(
      2.5,
      2,
      false,
      false,
      3.1,
      2.0,
      1.5,
      false,
      false,
      '',
      undefined,
      undefined,
      'end',
      'start'
    );
    expect(startX).not.toBe(end);
    expect(startY).not.toBe(end);
    expect(startX).not.toBe(startY);
  });

  it('includes all parameters in key', () => {
    const key = socketCacheKey(1.5, 2.5, true, true, 3.1, 2.4, 1.75, true, true, '');
    expect(key).toMatch(/^v2\|/);
    expect(key).toContain('1.5');
    expect(key).toContain('2.5');
    expect(key).toContain('true');
    expect(key).toContain('3.1');
    expect(key).toContain('2.4');
    expect(key).toContain('1.75');
  });

  describe('magnet anchor (#2525)', () => {
    // Trailing arg: ..., gridUnitMm, maskHash, fracX, fracY, anchor
    const key = (gridUnit: number | { x: number; y: number }, anchor: 'edge' | 'center') =>
      socketCacheKey(
        1,
        1,
        true,
        false,
        3.1,
        2.0,
        1.5,
        false,
        false,
        '',
        gridUnit,
        undefined,
        'end',
        'end',
        anchor
      );

    it("is byte-identical between 'edge' and 'center' at the standard 42mm grid", () => {
      expect(key(42, 'center')).toBe(key(42, 'edge'));
    });

    it("distinguishes 'center' from 'edge' on an oversized square grid", () => {
      expect(key(50, 'center')).not.toBe(key(50, 'edge'));
    });

    it("distinguishes 'center' on an anisotropic grid whose Y pitch alone exceeds 42mm", () => {
      // The bug: keying on pitch.x only would collide these, reusing edge geometry
      // for a center-anchored bin whose Y magnets actually moved.
      expect(key({ x: 42, y: 50 }, 'center')).not.toBe(key({ x: 42, y: 50 }, 'edge'));
    });

    it("leaves the key unchanged for 'center' when magnets are off", () => {
      const off = (anchor: 'edge' | 'center') =>
        socketCacheKey(
          1,
          1,
          false,
          false,
          3.1,
          2.0,
          1.5,
          false,
          false,
          '',
          50,
          undefined,
          'end',
          'end',
          anchor
        );
      expect(off('center')).toBe(off('edge'));
    });
  });
});

describe('shape disposal', () => {
  beforeEach(() => {
    clearAllCaches();
  });

  describe('setLastSolid', () => {
    it('disposes previous shape when replacing', () => {
      const old = mockShape();
      const next = mockShape();
      setLastSolid(old);
      setLastSolid(next);

      expect(old.delete).toHaveBeenCalledOnce();
      expect(next.delete).not.toHaveBeenCalled();
      expect(getLastSolid()).toBe(next);
    });

    it('does not dispose when storing the same reference', () => {
      const shape = mockShape();
      setLastSolid(shape);
      setLastSolid(shape);

      expect(shape.delete).not.toHaveBeenCalled();
    });

    it('handles null → shape → null transitions', () => {
      const shape = mockShape();
      setLastSolid(null);
      setLastSolid(shape);
      setLastSolid(null);

      expect(shape.delete).toHaveBeenCalledOnce();
    });
  });

  describe('setPatternTemplateCache', () => {
    it('disposes previous shape on key change', () => {
      const old = mockShape();
      const next = mockShape();
      setPatternTemplateCache('key1', old);
      setPatternTemplateCache('key2', next);

      expect(old.delete).toHaveBeenCalledOnce();
      expect(next.delete).not.toHaveBeenCalled();
    });

    it('does not dispose when storing same reference', () => {
      const shape = mockShape();
      setPatternTemplateCache('key1', shape);
      setPatternTemplateCache('key2', shape);

      expect(shape.delete).not.toHaveBeenCalled();
    });
  });

  describe('clearAllCaches', () => {
    it('disposes singleton shapes', () => {
      const solid = mockShape();
      const pattern = mockShape();
      setLastSolid(solid);
      setPatternTemplateCache('k', pattern);

      clearAllCaches();

      expect(solid.delete).toHaveBeenCalledOnce();
      expect(pattern.delete).toHaveBeenCalledOnce();
      expect(getLastSolid()).toBeNull();
      expect(getPatternTemplateCache('k')).toBeNull();
    });

    it('clears every cache and the singletons when a shape throws on delete', () => {
      const damaged = mockShape();
      damaged.delete.mockImplementation(() => {
        throw new Error('damaged handle');
      });
      const wall = mockShape();
      const solid = mockShape();
      setFeatureCache('compartmentWalls', 'k', damaged);
      setFeatureCache('labelTabs', 'k', wall);
      setLastSolid(solid);

      expect(() => clearAllCaches()).toThrow('damaged handle');

      expect(wall.delete).toHaveBeenCalledOnce();
      expect(solid.delete).toHaveBeenCalledOnce();
      expect(getLastSolid()).toBeNull();
    });

    it('disposes featureToolCache shapes', () => {
      const wall = mockShape();
      setFeatureCache('compartmentWalls', 'k', wall);

      clearAllCaches();

      expect(wall.delete).toHaveBeenCalledOnce();
    });
  });
});

describe('cache stats exports', () => {
  beforeEach(() => {
    clearAllCaches();
    resetAllShapeCacheStats();
  });

  it('getAllShapeCacheStats returns stats for all LRU caches', () => {
    const stats = getAllShapeCacheStats();
    // 4 static caches (socket, lip, box, shell); feature caches created lazily
    expect(stats.length).toBeGreaterThanOrEqual(4);
    expect(stats.every((s) => s.hits === 0 && s.misses === 0)).toBe(true);
  });

  it('resetAllShapeCacheStats zeroes all counters', () => {
    // Force some misses by reading from empty caches
    const stats = getAllShapeCacheStats();
    expect(stats[0].hits).toBe(0);
    resetAllShapeCacheStats();
    const after = getAllShapeCacheStats();
    expect(after.every((s) => s.hits === 0 && s.misses === 0 && s.evictions === 0)).toBe(true);
  });
});
