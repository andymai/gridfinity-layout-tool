import { describe, expect, it, vi } from 'vitest';
import type { Shape3D } from 'brepjs';
import { clearBaseplateCaches, pocketTemplateCache, slabWithPocketsCache } from './baseplateCaches';

const shape = (onDelete: () => void = () => undefined): Shape3D =>
  ({ delete: vi.fn(onDelete) }) as unknown as Shape3D;

describe('clearBaseplateCaches', () => {
  it('empties both caches when a shape of the first throws on delete', () => {
    pocketTemplateCache.set(
      'pocket',
      shape(() => {
        throw new Error('damaged handle');
      })
    );
    const slab = shape();
    slabWithPocketsCache.set('slab', slab);

    expect(() => clearBaseplateCaches()).toThrow('damaged handle');

    expect(pocketTemplateCache.size).toBe(0);
    expect(slabWithPocketsCache.size).toBe(0);
    expect(slab.delete).toHaveBeenCalledOnce();
  });
});
