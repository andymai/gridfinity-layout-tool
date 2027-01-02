/**
 * Versions in the keys of the saved preview meshes (`meshPersistence.ts`).
 *
 * When a change gives other mesh data for the same input, raise the narrowest
 * version that covers it, so the other saved previews stay valid. A missed raise
 * is visible: the layout shows a saved mesh without building it again.
 */

import type { KernelName } from '@/shared/generation/bridge';

/** Raise it when bins and items change on every kernel, as with a new tessellation tolerance. */
export const MESH_CACHE_VERSION = 'v32';

/** Raise it when only bins change, with their lids and other companion parts. */
export const BIN_MESH_REVISION = 'bin84';

/** Raise it when only items change: an item builds other geometry from the same structure. */
export const ITEM_MESH_REVISION = 'item5';

/**
 * Raise the entry of each kernel whose output changes: a kernel or brepjs
 * upgrade, or a fix in a code path of one kernel. `manifold` only makes drafts,
 * which are never saved.
 */
export const KERNEL_MESH_REVISION: Record<KernelName, string> = {
  'occt-wasm': 'r12',
  brepkit: 'r9',
  manifold: 'r1',
};
