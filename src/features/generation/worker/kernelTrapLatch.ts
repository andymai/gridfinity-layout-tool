/**
 * Keeps the first trap that the geometry kernel throws. Builders fall back on
 * any kernel error, so a trap inside one of them would otherwise end as a bin
 * without that part, built on an instance that must not be used again (see
 * `isWasmTrap`).
 */
import type { OcctWasmModule } from 'occt-wasm';
import { isWasmTrap } from '@/shared/generation/wasmTrap';

interface Latch {
  first: { readonly trap: unknown } | null;
}

let current: Latch = { first: null };

function propertyNames(kernel: object): Set<string> {
  const names = new Set<string>();
  for (let at: object | null = kernel; at && at !== Object.prototype;) {
    for (const name of Object.getOwnPropertyNames(at)) names.add(name);
    at = Reflect.getPrototypeOf(at);
  }
  names.delete('constructor');
  return names;
}

/**
 * Make each method of `kernel` latch the trap it throws. Every error still reaches
 * the caller. After a trap each method throws it at once: a call into the broken
 * instance can hang until the export times out.
 */
export function latchTraps<T extends object>(kernel: T): T {
  const latch = current;
  for (const name of propertyNames(kernel)) {
    const method: unknown = Reflect.get(kernel, name);
    if (typeof method !== 'function') continue;
    const value = function (this: unknown, ...args: unknown[]): unknown {
      if (latch.first) throw latch.first.trap;
      try {
        return Reflect.apply(method, this, args);
      } catch (e) {
        if (isWasmTrap(e)) latch.first ??= { trap: e };
        throw e;
      }
    };
    Object.defineProperty(kernel, name, { value, configurable: true, writable: true });
  }
  return kernel;
}

/**
 * {@link latchTraps} for each layer of an occt-wasm kernel, because the adapter catches
 * some errors itself: of the raw kernel in `distance`, for one, and of the vectors it
 * returns in `surfaceCenterOfMass`. Returns the adapter.
 */
export function latchOcct<T extends object>(raw: object, module: OcctWasmModule, adapter: T): T {
  latchTraps(raw);
  for (const Vector of [module.VectorDouble, module.VectorInt, module.VectorUint32]) {
    latchTraps(Vector.prototype as object);
  }
  return latchTraps(adapter);
}

/** The first trap of the kernel in use. It stays: only a new kernel is sound. */
export function latchedTrap(): { readonly trap: unknown } | null {
  return current.first;
}

export function throwLatchedTrap(): void {
  if (current.first) throw current.first.trap;
}

/**
 * For a process that loads a new kernel after a trap, where the worker ends. The old
 * kernel keeps its own latch, so what still holds a shape of it cannot enter it.
 */
export function startNewLatch(): void {
  current = { first: null };
}

/** What stopped a request: the trap in `e`, or else one caught earlier, which made `e` follow. */
export function trapBehind(e: unknown): unknown {
  return current.first && !isWasmTrap(e) ? current.first.trap : e;
}
