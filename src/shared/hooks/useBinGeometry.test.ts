import { describe, it, expect, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import * as THREE from 'three';
import { createBinGeometry, useBinGeometry } from '@/shared/hooks/useBinGeometry';

describe('useBinGeometry', () => {
  describe('createBinGeometry', () => {
    describe('overhang', () => {
      const size = { width: 2, depth: 2, height: 1, baseColor: '#ff0000' };
      const straight = { left: 0.5, right: 0, front: 0.25, back: 0 };
      const points = (geometry: THREE.BufferGeometry): THREE.Vector3[] => {
        const position = geometry.getAttribute('position');
        return Array.from({ length: position.count }, (_, i) =>
          new THREE.Vector3().fromBufferAttribute(position, i)
        );
      };
      const boxOf = (geometry: THREE.BufferGeometry): THREE.Box3 =>
        new THREE.Box3().setFromPoints(points(geometry));

      it('widens the box itself and leaves it hollow to the new wall', () => {
        const plain = points(createBinGeometry(size));
        const wide = points(
          createBinGeometry({
            ...size,
            overhang: {
              bodyZ: 0,
              reaches: [
                { z: 0, ...straight },
                { z: 1, ...straight },
              ],
            },
          })
        );
        const box = new THREE.Box3().setFromPoints(wide);
        expect(box.min.toArray().slice(0, 2)).toEqual([-0.5, -0.25]);
        expect(box.max.toArray().slice(0, 2)).toEqual([2, 2]);
        // No solid stands in for the overhang: the same faces, each moved out with its wall.
        expect(wide).toHaveLength(plain.length);
        const innerLeft = (list: THREE.Vector3[]): number =>
          Math.min(
            ...list.map((v) => v.x).filter((x) => x > Math.min(...list.map((v) => v.x)) + 0.05)
          );
        expect(innerLeft(wide) - box.min.x).toBeCloseTo(innerLeft(plain), 5);
      });

      it('bends the walls where a taper does', () => {
        const none = { left: 0, right: 0, front: 0, back: 0 };
        const geometry = createBinGeometry({
          ...size,
          overhang: {
            bodyZ: 0,
            reaches: [
              { z: 0, ...none },
              { z: 0.5, ...none, left: 0.4 },
              { z: 1, ...none, left: 0.4 },
            ],
          },
        });
        const outerAt = (z: number): number =>
          Math.min(
            ...points(geometry)
              .filter((v) => Math.abs(v.z - z) < 1e-5)
              .map((v) => v.x)
          );
        expect(outerAt(0.5)).toBeCloseTo(-0.4, 5);
        expect(outerAt(0.03)).toBeCloseTo(-0.024, 5);
        expect(boxOf(geometry).min.x).toBeCloseTo(-0.4, 5);
      });

      it('starts the bevel above the ledge of a very low bin, so its floor stays inside', () => {
        const none = { left: 0, right: 0, front: 0, back: 0 };
        // 2U of 3 mm each: the bevel would start below the 4.75 mm of the socket.
        const ledge = 4.75 / 42;
        const geometry = createBinGeometry({
          ...size,
          height: 6 / 42,
          overhang: {
            bodyZ: ledge,
            reaches: [
              { z: 0, ...none },
              { z: ledge - 0.0005, ...none },
              { z: ledge, ...none, left: 0.5 },
              { z: 6 / 42, ...none, left: 0.5 },
            ],
          },
        });
        const atLedge = points(geometry).filter((v) => Math.abs(v.z - ledge) < 1e-5);
        expect(Math.min(...atLedge.map((v) => v.x))).toBeCloseTo(-0.5, 5);
      });

      it('puts the body on its feet, with the whole cavity in the body', () => {
        const none = { left: 0, right: 0, front: 0, back: 0 };
        const geometry = createBinGeometry({
          ...size,
          overhang: {
            bodyZ: 0.2,
            reaches: [
              { z: 0, ...none },
              { z: 0.199, ...none },
              { z: 0.2, ...straight },
              { z: 1, ...straight },
            ],
          },
        });
        const list = points(geometry);
        const below = list.filter((v) => v.z < 0.1995);
        expect(Math.min(...below.map((v) => v.x))).toBeCloseTo(0, 5);
        expect(Math.min(...list.filter((v) => v.z > 0.1995).map((v) => v.x))).toBeCloseTo(-0.5, 5);
        // Below the underside, only the feet: their four corners, and no floor of the cavity.
        expect(below.every((v) => [0, 2].includes(v.x) && [0, 2].includes(v.y))).toBe(true);
      });

      it('bends the ends of a divider with the walls that they meet', () => {
        const none = { left: 0, right: 0, front: 0, back: 0 };
        const list = points(
          createBinGeometry({
            ...size,
            dividers: {
              sig: 'd',
              segments: [{ x: 0, y: 0.5, length: 1, orientation: 'horizontal' as const }],
              thickness: 0.04,
              height: null,
            },
            overhang: {
              bodyZ: 0,
              reaches: [
                { z: 0, ...none },
                { z: 0.5, ...none, left: 0.4 },
                { z: 1, ...none, left: 0.4 },
              ],
            },
          })
        ).filter((v) => Math.abs(v.z - 0.5) < 1e-5);
        const divider = list.filter((v) => Math.abs(v.y - 1) < 0.05).map((v) => v.x);
        expect(Math.min(...divider)).toBeCloseTo(-0.4 + 0.08, 5);
        expect(Math.max(...divider)).toBeCloseTo(2 - 0.08, 5);
      });

      it('spreads dividers over the wider inside', () => {
        const dividers = {
          sig: 'd',
          segments: [{ x: 0.5, y: 0, length: 1, orientation: 'vertical' as const }],
          thickness: 0.04,
          height: 0.4,
        };
        const all = { left: 1, right: 0, front: 0, back: 0 };
        const top = points(
          createBinGeometry({
            ...size,
            dividers,
            overhang: {
              bodyZ: 0,
              reaches: [
                { z: 0, ...all },
                { z: 1, ...all },
              ],
            },
          })
        ).filter((v) => Math.abs(v.z - 0.44) < 1e-5);
        const across = top.map((v) => v.x);
        expect(Math.min(...across)).toBeCloseTo(0.5 - (0.02 * 2.84) / 1.84, 5);
        expect(Math.max(...across)).toBeCloseTo(0.5 + (0.02 * 2.84) / 1.84, 5);
      });
    });

    describe('geometry structure', () => {
      it('creates a BufferGeometry', () => {
        const geometry = createBinGeometry({
          width: 1,
          depth: 1,
          height: 1,
          baseColor: '#ff0000',
        });

        expect(geometry).toBeInstanceOf(THREE.BufferGeometry);
        geometry.dispose();
      });

      it('has position attribute', () => {
        const geometry = createBinGeometry({
          width: 1,
          depth: 1,
          height: 1,
          baseColor: '#00ff00',
        });

        expect(geometry.attributes.position).toBeDefined();
        expect(geometry.attributes.position.itemSize).toBe(3);
        geometry.dispose();
      });

      it('has color attribute', () => {
        const geometry = createBinGeometry({
          width: 1,
          depth: 1,
          height: 1,
          baseColor: '#0000ff',
        });

        expect(geometry.attributes.color).toBeDefined();
        expect(geometry.attributes.color.itemSize).toBe(3);
        geometry.dispose();
      });

      it('position and color arrays have same vertex count', () => {
        const geometry = createBinGeometry({
          width: 2,
          depth: 2,
          height: 2,
          baseColor: '#ffffff',
        });

        const positionCount = geometry.attributes.position.count;
        const colorCount = geometry.attributes.color.count;

        expect(positionCount).toBe(colorCount);
        geometry.dispose();
      });

      it('generates expected number of vertices for bin faces', () => {
        // A bin has multiple faces:
        // - 4 outer walls
        // - 4 top bevels
        // - 1 exterior floor
        // - 1 interior floor
        // - 4 interior walls
        // - 4 top rim segments
        // Total: 18 quads × 6 vertices per quad = 108 vertices
        const geometry = createBinGeometry({
          width: 1,
          depth: 1,
          height: 1,
          baseColor: '#ff0000',
        });

        const vertexCount = geometry.attributes.position.count;

        // 18 quads * 6 vertices per quad = 108
        expect(vertexCount).toBe(108);
        geometry.dispose();
      });
    });

    describe('dimension handling', () => {
      it('creates geometry for small bins', () => {
        const geometry = createBinGeometry({
          width: 0.5,
          depth: 0.5,
          height: 0.5,
          baseColor: '#ff0000',
        });

        expect(geometry.attributes.position.count).toBeGreaterThan(0);
        geometry.dispose();
      });

      it('creates geometry for large bins', () => {
        const geometry = createBinGeometry({
          width: 10,
          depth: 8,
          height: 12,
          baseColor: '#00ff00',
        });

        expect(geometry.attributes.position.count).toBeGreaterThan(0);
        geometry.dispose();
      });

      it('creates geometry for non-square bins', () => {
        const geometry = createBinGeometry({
          width: 3,
          depth: 1,
          height: 2,
          baseColor: '#0000ff',
        });

        expect(geometry.attributes.position.count).toBeGreaterThan(0);
        geometry.dispose();
      });

      it('handles fractional dimensions', () => {
        const geometry = createBinGeometry({
          width: 1.5,
          depth: 2.5,
          height: 3.25,
          baseColor: '#ffff00',
        });

        expect(geometry.attributes.position.count).toBeGreaterThan(0);
        geometry.dispose();
      });
    });

    describe('color handling', () => {
      it('handles hex color strings', () => {
        const geometry = createBinGeometry({
          width: 1,
          depth: 1,
          height: 1,
          baseColor: '#ff5500',
        });

        const colors = geometry.attributes.color.array;
        expect(colors.length).toBeGreaterThan(0);
        geometry.dispose();
      });

      it('handles rgb color strings', () => {
        const geometry = createBinGeometry({
          width: 1,
          depth: 1,
          height: 1,
          baseColor: 'rgb(255, 128, 0)',
        });

        expect(geometry.attributes.color.count).toBeGreaterThan(0);
        geometry.dispose();
      });

      it('handles named colors', () => {
        const geometry = createBinGeometry({
          width: 1,
          depth: 1,
          height: 1,
          baseColor: 'red',
        });

        expect(geometry.attributes.color.count).toBeGreaterThan(0);
        geometry.dispose();
      });

      it('applies base color to vertices', () => {
        const geometry = createBinGeometry({
          width: 1,
          depth: 1,
          height: 1,
          baseColor: '#ff0000', // Red
        });

        const colors = geometry.attributes.color.array as Float32Array;

        // Check that at least some vertices have red-ish color
        // (not all will be exact red due to darkening on some faces)
        let hasRedVertices = false;
        for (let i = 0; i < colors.length; i += 3) {
          if (colors[i] > 0.5 && colors[i + 1] < 0.5 && colors[i + 2] < 0.5) {
            hasRedVertices = true;
            break;
          }
        }
        expect(hasRedVertices).toBe(true);
        geometry.dispose();
      });

      it('has darkened interior faces', () => {
        const geometry = createBinGeometry({
          width: 2,
          depth: 2,
          height: 2,
          baseColor: '#ffffff', // White - easier to see darkening
        });

        const colors = geometry.attributes.color.array as Float32Array;

        // There should be some vertices with lightness < 1 (darkened)
        let hasDarkenedFaces = false;
        for (let i = 0; i < colors.length; i += 3) {
          const r = colors[i];
          const g = colors[i + 1];
          const b = colors[i + 2];
          // If any RGB component is significantly less than 1, it's darkened
          if (r < 0.9 || g < 0.9 || b < 0.9) {
            hasDarkenedFaces = true;
            break;
          }
        }
        expect(hasDarkenedFaces).toBe(true);
        geometry.dispose();
      });
    });

    describe('geometry bounds', () => {
      it('stays within expected bounds', () => {
        const geometry = createBinGeometry({
          width: 2,
          depth: 3,
          height: 4,
          baseColor: '#ff0000',
        });

        geometry.computeBoundingBox();
        const box = geometry.boundingBox!;

        // X should be from 0 to width
        expect(box.min.x).toBeCloseTo(0, 2);
        expect(box.max.x).toBeCloseTo(2, 2);

        // Y should be from 0 to depth
        expect(box.min.y).toBeCloseTo(0, 2);
        expect(box.max.y).toBeCloseTo(3, 2);

        // Z should be from ~0 (small gap) to height
        expect(box.min.z).toBeGreaterThanOrEqual(0);
        expect(box.min.z).toBeLessThan(0.1); // Small floor gap
        expect(box.max.z).toBeCloseTo(4, 2);

        geometry.dispose();
      });

      it('has correct dimensions for 1x1x1 bin', () => {
        const geometry = createBinGeometry({
          width: 1,
          depth: 1,
          height: 1,
          baseColor: '#0000ff',
        });

        geometry.computeBoundingBox();
        const box = geometry.boundingBox!;

        expect(box.max.x - box.min.x).toBeCloseTo(1, 1);
        expect(box.max.y - box.min.y).toBeCloseTo(1, 1);
        expect(box.max.z - box.min.z).toBeCloseTo(1, 1);

        geometry.dispose();
      });
    });

    describe('vertex normals', () => {
      it('has computed normals', () => {
        const geometry = createBinGeometry({
          width: 1,
          depth: 1,
          height: 1,
          baseColor: '#ff0000',
        });

        expect(geometry.attributes.normal).toBeDefined();
        expect(geometry.attributes.normal.count).toBe(geometry.attributes.position.count);
        geometry.dispose();
      });

      it('normals are unit vectors', () => {
        const geometry = createBinGeometry({
          width: 1,
          depth: 1,
          height: 1,
          baseColor: '#00ff00',
        });

        const normals = geometry.attributes.normal.array as Float32Array;

        for (let i = 0; i < normals.length; i += 3) {
          const length = Math.sqrt(normals[i] ** 2 + normals[i + 1] ** 2 + normals[i + 2] ** 2);
          expect(length).toBeCloseTo(1, 2);
        }

        geometry.dispose();
      });
    });

    describe('edge cases', () => {
      it('handles very thin bins (small height)', () => {
        const geometry = createBinGeometry({
          width: 2,
          depth: 2,
          height: 0.1,
          baseColor: '#ff00ff',
        });

        expect(geometry.attributes.position.count).toBeGreaterThan(0);
        geometry.dispose();
      });

      it('handles very tall bins (large height)', () => {
        const geometry = createBinGeometry({
          width: 1,
          depth: 1,
          height: 50,
          baseColor: '#00ffff',
        });

        expect(geometry.attributes.position.count).toBeGreaterThan(0);
        geometry.dispose();
      });

      it('handles very wide bins', () => {
        const geometry = createBinGeometry({
          width: 20,
          depth: 1,
          height: 1,
          baseColor: '#ff0000',
        });

        expect(geometry.attributes.position.count).toBeGreaterThan(0);
        geometry.dispose();
      });
    });
  });

  describe('compartment dividers', () => {
    const twoSegmentDividers = {
      sig: 'design-1:2026-01-01',
      segments: [
        { x: 0.5, y: 0, length: 1, orientation: 'vertical' as const },
        { x: 0, y: 0.5, length: 0.5, orientation: 'horizontal' as const },
      ],
      thickness: 0.03,
      height: null,
    };

    it('adds 5 quads (30 vertices) per divider segment', () => {
      const geometry = createBinGeometry({
        width: 2,
        depth: 2,
        height: 1,
        baseColor: '#ff0000',
        dividers: twoSegmentDividers,
      });

      // Base bin is 18 quads (108 vertices); each divider adds 4 sides + top
      expect(geometry.attributes.position.count).toBe(108 + 2 * 30);
      geometry.dispose();
    });

    it('produces no NaN positions with dividers', () => {
      const geometry = createBinGeometry({
        width: 2,
        depth: 3,
        height: 2,
        baseColor: '#00ff00',
        dividers: twoSegmentDividers,
      });

      const positions = geometry.attributes.position.array as Float32Array;
      for (let i = 0; i < positions.length; i++) {
        expect(Number.isFinite(positions[i])).toBe(true);
      }
      geometry.dispose();
    });

    it('keeps divider vertices inside the bin footprint', () => {
      const geometry = createBinGeometry({
        width: 2,
        depth: 2,
        height: 1,
        baseColor: '#0000ff',
        dividers: twoSegmentDividers,
      });

      geometry.computeBoundingBox();
      const box = geometry.boundingBox as THREE.Box3;
      expect(box.min.x).toBeGreaterThanOrEqual(0);
      expect(box.max.x).toBeLessThanOrEqual(2);
      expect(box.min.y).toBeGreaterThanOrEqual(0);
      expect(box.max.y).toBeLessThanOrEqual(2);
      expect(box.max.z).toBeLessThanOrEqual(1);
      geometry.dispose();
    });

    it('truncates partial-height dividers below the rim', () => {
      const partialHeight = 0.2;
      const geometry = createBinGeometry({
        width: 2,
        depth: 2,
        height: 1,
        baseColor: '#ff0000',
        dividers: { ...twoSegmentDividers, height: partialHeight },
      });

      // Divider top sits at interior floor (zGap 0.03 + offset 0.01) + height
      const expectedTopZ = 0.04 + partialHeight;
      const positions = geometry.attributes.position.array as Float32Array;
      let hasDividerTop = false;
      for (let i = 2; i < positions.length; i += 3) {
        if (Math.abs(positions[i] - expectedTopZ) < 1e-6) {
          hasDividerTop = true;
          break;
        }
      }
      expect(hasDividerTop).toBe(true);
      geometry.dispose();
    });

    it('empty segments produce the same geometry as no dividers', () => {
      const plain = createBinGeometry({
        width: 1,
        depth: 1,
        height: 1,
        baseColor: '#ff0000',
      });
      const withEmpty = createBinGeometry({
        width: 1,
        depth: 1,
        height: 1,
        baseColor: '#ff0000',
        dividers: { sig: 'x', segments: [], thickness: 0.03, height: null },
      });

      expect(withEmpty.attributes.position.count).toBe(plain.attributes.position.count);
      plain.dispose();
      withEmpty.dispose();
    });
  });

  describe('useBinGeometry hook', () => {
    it('returns a BufferGeometry', () => {
      const { result } = renderHook(() =>
        useBinGeometry({ width: 1, depth: 1, height: 1, baseColor: '#ff0000' })
      );

      expect(result.current).toBeInstanceOf(THREE.BufferGeometry);
    });

    it('memoizes geometry for same props', () => {
      const props = { width: 1, depth: 1, height: 1, baseColor: '#ff0000' };
      const { result, rerender } = renderHook(() => useBinGeometry(props));

      const initialGeometry = result.current;

      rerender();

      // Same object reference due to memoization
      expect(result.current).toBe(initialGeometry);
    });

    it('creates new geometry when width changes', () => {
      const { result, rerender } = renderHook(
        ({ width }) => useBinGeometry({ width, depth: 1, height: 1, baseColor: '#ff0000' }),
        { initialProps: { width: 1 } }
      );

      const initialGeometry = result.current;

      rerender({ width: 2 });

      expect(result.current).not.toBe(initialGeometry);
    });

    it('creates new geometry when depth changes', () => {
      const { result, rerender } = renderHook(
        ({ depth }) => useBinGeometry({ width: 1, depth, height: 1, baseColor: '#ff0000' }),
        { initialProps: { depth: 1 } }
      );

      const initialGeometry = result.current;

      rerender({ depth: 2 });

      expect(result.current).not.toBe(initialGeometry);
    });

    it('creates new geometry when height changes', () => {
      const { result, rerender } = renderHook(
        ({ height }) => useBinGeometry({ width: 1, depth: 1, height, baseColor: '#ff0000' }),
        { initialProps: { height: 1 } }
      );

      const initialGeometry = result.current;

      rerender({ height: 2 });

      expect(result.current).not.toBe(initialGeometry);
    });

    it('creates new geometry when color changes', () => {
      const { result, rerender } = renderHook(
        ({ baseColor }) => useBinGeometry({ width: 1, depth: 1, height: 1, baseColor }),
        { initialProps: { baseColor: '#ff0000' } }
      );

      const initialGeometry = result.current;

      rerender({ baseColor: '#00ff00' });

      expect(result.current).not.toBe(initialGeometry);
    });

    it('creates new geometry when dividers change', () => {
      const dividersA = {
        sig: 'a',
        segments: [{ x: 0.5, y: 0, length: 1, orientation: 'vertical' as const }],
        thickness: 0.03,
        height: null,
      };
      const dividersB = { ...dividersA, sig: 'b' };
      const { result, rerender } = renderHook(
        ({ dividers }) =>
          useBinGeometry({ width: 1, depth: 1, height: 1, baseColor: '#ff0000', dividers }),
        { initialProps: { dividers: dividersA } }
      );

      const initialGeometry = result.current;

      rerender({ dividers: dividersB });

      expect(result.current).not.toBe(initialGeometry);
    });

    it('disposes geometry on dependency change', () => {
      const { result, rerender } = renderHook(
        ({ width }) => useBinGeometry({ width, depth: 1, height: 1, baseColor: '#ff0000' }),
        { initialProps: { width: 1 } }
      );

      const initialGeometry = result.current;
      const disposeSpy = vi.spyOn(initialGeometry, 'dispose');

      rerender({ width: 2 });

      expect(disposeSpy).toHaveBeenCalled();
    });

    it('disposes geometry on unmount', () => {
      const { result, unmount } = renderHook(() =>
        useBinGeometry({ width: 1, depth: 1, height: 1, baseColor: '#ff0000' })
      );

      const geometry = result.current;
      const disposeSpy = vi.spyOn(geometry, 'dispose');

      unmount();

      expect(disposeSpy).toHaveBeenCalled();
    });
  });

  describe('geometry consistency', () => {
    it('produces same vertex count for same dimensions', () => {
      const geometry1 = createBinGeometry({
        width: 2,
        depth: 3,
        height: 4,
        baseColor: '#ff0000',
      });
      const geometry2 = createBinGeometry({
        width: 2,
        depth: 3,
        height: 4,
        baseColor: '#00ff00',
      });

      expect(geometry1.attributes.position.count).toBe(geometry2.attributes.position.count);

      geometry1.dispose();
      geometry2.dispose();
    });

    it('produces identical positions for same dimensions', () => {
      const geometry1 = createBinGeometry({
        width: 2,
        depth: 3,
        height: 4,
        baseColor: '#ff0000',
      });
      const geometry2 = createBinGeometry({
        width: 2,
        depth: 3,
        height: 4,
        baseColor: '#00ff00',
      });

      const pos1 = geometry1.attributes.position.array;
      const pos2 = geometry2.attributes.position.array;

      expect(pos1).toEqual(pos2);

      geometry1.dispose();
      geometry2.dispose();
    });

    it('different dimensions produce different positions', () => {
      const geometry1 = createBinGeometry({
        width: 1,
        depth: 1,
        height: 1,
        baseColor: '#ff0000',
      });
      const geometry2 = createBinGeometry({
        width: 2,
        depth: 2,
        height: 2,
        baseColor: '#ff0000',
      });

      const pos1 = Array.from(geometry1.attributes.position.array);
      const pos2 = Array.from(geometry2.attributes.position.array);

      // Arrays should NOT be equal
      expect(pos1).not.toEqual(pos2);

      geometry1.dispose();
      geometry2.dispose();
    });
  });
});

describe('createBinGeometry shear', () => {
  it('leans everything above the pivot and leaves the base where it stands', () => {
    const upright = createBinGeometry({ width: 1, depth: 1, height: 1, baseColor: '#888888' });
    const leaning = createBinGeometry({
      width: 1,
      depth: 1,
      height: 1,
      baseColor: '#888888',
      shear: { x: 0.5, y: 0, pivot: 0.1 },
    });
    const a = upright.getAttribute('position');
    const b = leaning.getAttribute('position');
    for (let i = 0; i < a.count; i++) {
      const rise = Math.max(0, a.getZ(i) - 0.1);
      expect(b.getX(i)).toBeCloseTo(a.getX(i) + 0.5 * rise, 6);
      expect(b.getY(i)).toBeCloseTo(a.getY(i), 6);
      expect(b.getZ(i)).toBeCloseTo(a.getZ(i), 6);
    }
    upright.dispose();
    leaning.dispose();
  });
});
