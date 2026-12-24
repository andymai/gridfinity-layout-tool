import { useLabsStore } from '@/core/store/labs';
import type { KernelName } from './types';

/**
 * Pick the geometry kernel from labs flags. occt-wasm is the default engine;
 * `brepkit_kernel` opts into the alternative Rust-native kernel.
 */
export function resolveKernel(): KernelName {
  const labs = useLabsStore.getState();
  if (labs.isFeatureEnabled('brepkit_kernel')) return 'brepkit';
  return 'occt-wasm';
}
