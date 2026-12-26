// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { MeshData } from '@/features/generation/bridge/types';
import { isWasmTrap } from '@/shared/generation/wasmTrap';
import { squareFrustum } from '@/test/meshFixtures';
import { createRowRecorder, measure, watchTraps } from './__kernel-tests__/geometryRows';
import type { RowRecorder } from './__kernel-tests__/geometryRows';

function block(height = 10, flippedSide = false): MeshData {
  const { positions, indices } = squareFrustum(20, 20, height);
  // The front side, corners 0 1 5 4, split along its other diagonal.
  if (flippedSide) indices.set([0, 1, 4, 1, 5, 4], 12);
  return {
    vertices: positions,
    normals: new Float32Array(positions.length),
    indices,
    edgeVertices: new Float32Array(),
    triangleCount: indices.length / 3,
  };
}

const trap = (): never => {
  throw new WebAssembly.RuntimeError('memory access out of bounds');
};

describe('createRowRecorder', () => {
  it('writes one row per mesh, and numbers the pieces of a set', () => {
    const recorder = createRowRecorder(() => {});
    recorder.record(
      'a/export/bin',
      () => block(),
      () => ({ solidShells: 1 })
    );
    recorder.record('a/export/divider', () => [block(5), block(6)]);
    recorder.record('a/export/lid', () => null);

    expect(recorder.rows()).toEqual([
      expect.objectContaining({ name: 'a/export/bin', ok: true, volume: 4000, solidShells: 1 }),
      expect.objectContaining({ name: 'a/export/divider-1', ok: true, volume: 2000 }),
      expect.objectContaining({ name: 'a/export/divider-2', ok: true, volume: 2400 }),
    ]);
  });

  it('writes the error of a build that fails, and goes on', () => {
    const recorder = createRowRecorder(() => {});
    recorder.record('a/export/bin', () => {
      throw new Error('no wire');
    });
    recorder.record('b/export/bin', () => ({ ...block(), triangleCount: 0 }));
    recorder.record('c/export/bin', () => block());

    expect(recorder.rows()).toEqual([
      { name: 'a/export/bin', ok: false, ms: expect.any(Number), error: 'no wire' },
      { name: 'b/export/bin', ok: false, ms: expect.any(Number), error: 'the mesh is empty' },
      expect.objectContaining({ name: 'c/export/bin', ok: true }),
    ]);
  });

  it('gives no rows after a build that traps the kernel', () => {
    const recorder = createRowRecorder(() => {});
    recorder.record('a/export/bin', () => block());
    expect(() => recorder.record('b/export/bin', trap)).toThrow(WebAssembly.RuntimeError);
    expect(recorder.rows()).toBeNull();
  });

  it.each([
    ['a trap', trap],
    [
      'any other error',
      () => {
        throw new Error('Cannot pass deleted object');
      },
    ],
  ])('gives no rows after %s in the reset before a row', (_, fail) => {
    let resets = 0;
    const recorder = createRowRecorder(() => {
      resets += 1;
      if (resets === 2) fail();
    });
    recorder.record('a/export/bin', () => block());
    expect(() => recorder.record('b/export/bin', () => block())).toThrow();
    recorder.record('c/export/bin', () => block());
    expect(recorder.rows()).toBeNull();
  });

  describe('after a kernel error that a builder hides', () => {
    function recordHiding(fail: () => void): RowRecorder {
      class Kernel {
        fuse(): void {
          fail();
        }
      }
      const kernel = new (class extends Kernel {})();
      const recorder = createRowRecorder(() => {}, watchTraps(kernel));
      const hidesIt = (): MeshData => {
        expect(() => kernel.fuse()).toThrow();
        return block();
      };
      try {
        recorder.record('a/export/bin', hidesIt);
      } catch (e) {
        expect(isWasmTrap(e)).toBe(true);
      }
      return recorder;
    }

    it('gives no rows if it is a trap', () => {
      expect(recordHiding(trap).rows()).toBeNull();
    });

    it('writes the row if it is not', () => {
      const recorder = recordHiding(() => {
        throw new Error('no wire');
      });
      expect(recorder.rows()).toEqual([expect.objectContaining({ ok: true })]);
    });
  });
});

describe('measure', () => {
  it('sees points that are joined another way', () => {
    const { triangleHash, ...before } = measure(block());
    const { triangleHash: flippedHash, ...after } = measure(block(10, true));
    expect(after).toEqual(before);
    expect(flippedHash).not.toBe(triangleHash);
  });

  it('gives the same hashes for the same triangles in another order', () => {
    const mesh = block();
    const indices = new Uint32Array([...mesh.indices.slice(3), ...mesh.indices.slice(0, 3)]);
    expect(measure({ ...mesh, indices })).toEqual(measure(mesh));
  });

  it('counts the closed surfaces and the open edges', () => {
    const mesh = block();
    expect(measure(mesh)).toMatchObject({ shells: 1, boundaryEdges: 0, triangles: 12 });
    const open = { ...mesh, indices: mesh.indices.slice(3), triangleCount: 11 };
    expect(measure(open)).toMatchObject({ shells: 1, boundaryEdges: 3 });
  });
});
