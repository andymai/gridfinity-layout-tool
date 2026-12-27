import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as KernelTrapLatch from './kernelTrapLatch';

const TRAP_MESSAGE = 'memory access out of bounds';

describe('latchTraps', () => {
  class Kernel {
    readonly kernelId = 'occt-wasm';
    scale = 2;
    late = (failure: Error): never => {
      throw failure;
    };
    grow(size: number): number {
      return size * this.scale;
    }
    fuse(failure: Error): never {
      throw failure;
    }
  }
  class Adapter extends Kernel {
    get owner(): string {
      return 'worker';
    }
  }
  const trap = (): Error => new WebAssembly.RuntimeError(TRAP_MESSAGE);

  let latchTraps: typeof KernelTrapLatch.latchTraps;
  let latchedTrap: typeof KernelTrapLatch.latchedTrap;
  let throwLatchedTrap: typeof KernelTrapLatch.throwLatchedTrap;
  let trapBehind: typeof KernelTrapLatch.trapBehind;
  let startNewLatch: typeof KernelTrapLatch.startNewLatch;

  beforeEach(async () => {
    // A trap stays latched for the rest of the module's life.
    vi.resetModules();
    ({ latchTraps, latchedTrap, throwLatchedTrap, trapBehind, startNewLatch } =
      await import('./kernelTrapLatch'));
  });

  it('returns the kernel it is given, which works as before', () => {
    const kernel = new Adapter();
    expect(latchTraps(kernel)).toBe(kernel);
    kernel.scale = 3;
    expect(kernel.grow(4)).toBe(12);
    expect(kernel).toMatchObject({ kernelId: 'occt-wasm', owner: 'worker' });
    expect(latchedTrap()).toBeNull();
  });

  it.each(['fuse', 'late'] as const)('keeps a trap from %s and throws it on', (method) => {
    const kernel = latchTraps(new Adapter());
    const error = trap();
    expect(() => kernel[method](error)).toThrow(error);
    expect(latchedTrap()).toEqual({ trap: error });
    expect(throwLatchedTrap).toThrow(error);
  });

  it('keeps the first trap', () => {
    const kernel = latchTraps(new Adapter());
    const first = trap();
    expect(() => kernel.fuse(first)).toThrow();
    expect(() => kernel.fuse(trap())).toThrow();
    expect(latchedTrap()?.trap).toBe(first);
  });

  it('does not enter the kernel again after a trap', () => {
    const kernel = latchTraps(new Adapter());
    const error = trap();
    expect(() => kernel.fuse(error)).toThrow(error);
    expect(() => kernel.grow(4)).toThrow(error);
  });

  it('gives a new kernel its own latch, and keeps the old kernel closed', () => {
    const broken = latchTraps(new Adapter());
    const error = trap();
    expect(() => broken.fuse(error)).toThrow(error);

    startNewLatch();
    const kernel = latchTraps(new Adapter());
    expect(kernel.grow(4)).toBe(8);
    expect(() => broken.grow(4)).toThrow(error);
    expect(latchedTrap()).toBeNull();
  });

  it('lets any other failure pass', () => {
    const kernel = latchTraps(new Adapter());
    const failure = new Error('BRep boolean operation failed');
    expect(() => kernel.fuse(failure)).toThrow(failure);
    expect(latchedTrap()).toBeNull();
    expect(trapBehind(failure)).toBe(failure);
  });

  it('finds the trap behind a later error, and keeps an error that wraps one', () => {
    const kernel = latchTraps(new Adapter());
    const caught = trap();
    expect(() => kernel.fuse(caught)).toThrow();
    const wrapped = new Error('Extrusion operation failed', { cause: trap() });
    expect(trapBehind(new Error('no wire'))).toBe(caught);
    expect(trapBehind(wrapped)).toBe(wrapped);
  });
});
