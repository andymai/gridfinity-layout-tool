/**
 * Keeps the first trap that the geometry kernel throws. Builders fall back on
 * any kernel error, so a trap inside one of them would otherwise end as a bin
 * without that part, built on an instance that must not be used again (see
 * `isWasmTrap`).
 */
import { isWasmTrap } from '@/shared/generation/wasmTrap';

let latched: { readonly trap: unknown } | null = null;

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
  for (const name of propertyNames(kernel)) {
    const method: unknown = Reflect.get(kernel, name);
    if (typeof method !== 'function') continue;
    const value = function (this: unknown, ...args: unknown[]): unknown {
      throwLatchedTrap();
      try {
        return Reflect.apply(method, this, args);
      } catch (e) {
        if (isWasmTrap(e)) latched ??= { trap: e };
        throw e;
      }
    };
    Object.defineProperty(kernel, name, { value, configurable: true, writable: true });
  }
  return kernel;
}

/** The first trap since the worker started. It stays: only a new worker has a sound kernel. */
export function latchedTrap(): { readonly trap: unknown } | null {
  return latched;
}

export function throwLatchedTrap(): void {
  if (latched) throw latched.trap;
}

/** What stopped a request: the trap in `e`, or else one caught earlier, which made `e` follow. */
export function trapBehind(e: unknown): unknown {
  return latched && !isWasmTrap(e) ? latched.trap : e;
}
