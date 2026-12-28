/* oxlint-disable react-refresh/only-export-components -- Context exports multiple hooks by design */
/**
 * Mutations Context - Provides a unified interface for layout mutations.
 *
 * All mutations route through the CQRS command bus, which validates commands,
 * captures undo snapshots, produces domain events, and delegates to the
 * layout store. The command bus is transparent — components use the same
 * `useMutations()` hook as before.
 *
 * @example
 * ```tsx
 * function MyComponent() {
 *   const { addBin, deleteBin } = useMutations();
 *   // Mutations flow through the command bus automatically
 * }
 * ```
 */

import { createContext, useContext, useMemo } from 'react';
import type { ReactNode } from 'react';
import { createCqrsMutations, commandBus } from '@/core/cqrs';
import type { ChangeSet, CommandBus, GridShiftChange, UpdateDrawerPayload } from '@/core/cqrs';
import type {
  Bin,
  BinUpdates,
  Layer,
  Category,
  BinId,
  LayerId,
  CategoryId,
  LayoutId,
  CloudShareInfo,
  StoredBaseplateParams,
  BaseplateDesignId,
  DrawerOutline,
  MagnetAnchor,
} from '@/core/types';
import type { Result, ValidationError, LayoutError } from '@/core/result';

/**
 * Mutation functions interface.
 * All mutations are routed through the CQRS command bus.
 */
export interface Mutations {
  // Bin operations
  addBin: (bin: Omit<Bin, 'id'>) => Result<BinId, ValidationError>;
  updateBin: (id: BinId, updates: BinUpdates) => Result<void, LayoutError>;
  deleteBin: (id: BinId) => Result<void, LayoutError>;
  deleteBins: (ids: BinId[]) => Result<void, LayoutError>;
  duplicateBin: (id: BinId) => Result<BinId, ValidationError | LayoutError>;
  moveBinToStaging: (id: BinId) => Result<void, LayoutError>;
  moveBinsToStaging: (ids: BinId[]) => Result<void, LayoutError>;
  /**
   * A bin that does not fit stays in the stash.
   * The value is how many bins it restored.
   */
  restoreBinsFromStaging: (
    ids: BinId[],
    layerId: LayerId
  ) => Result<number, ValidationError | LayoutError>;
  moveBinFromStaging: (
    id: BinId,
    layerId: LayerId,
    x: number,
    y: number
  ) => Result<void, ValidationError | LayoutError>;

  // Layer operations
  addLayer: () => Result<LayerId, LayoutError>;
  updateLayer: (id: LayerId, updates: Partial<Layer>) => Result<void, LayoutError>;
  deleteLayer: (id: LayerId) => Result<void, LayoutError>;
  reorderLayers: (fromIndex: number, toIndex: number) => Result<void, LayoutError>;

  // Drawer operations
  updateDrawer: (updates: UpdateDrawerPayload) => void;
  setDrawerOutline: (outline: DrawerOutline | null) => Result<void, LayoutError>;

  // Category operations
  addCategory: (category: Omit<Category, 'id'>) => Result<CategoryId, LayoutError>;
  updateCategory: (id: CategoryId, updates: Partial<Category>) => Result<void, LayoutError>;
  deleteCategory: (id: CategoryId) => Result<void, LayoutError>;

  // Bulk operations
  fillLayer: (
    layerId: LayerId,
    width: number,
    depth: number,
    categoryId: CategoryId,
    halfGridMode?: boolean
  ) => number;
  fillLayerGaps: (layerId: LayerId, categoryId: CategoryId, halfGridMode?: boolean) => number;
  /** Resolves the whole selection at once; `err.reason` is an `ExpandBlockedReason`. */
  expandBinsToFit: (ids: BinId[]) => Result<number, LayoutError>;
  clearLayer: (layerId: LayerId) => number;

  // Layout metadata
  /** All ops or none, as one undo step. The value maps each op `ref` to its new id. */
  applyChangeSet: (
    changeSet: ChangeSet
  ) => Result<{ refs: Readonly<Record<string, string>> }, ValidationError | LayoutError>;
  setName: (name: string) => void;
  setPrintBedSize: (size: number, depth?: number) => void;
  setGridUnitMm: (mm: number) => void;
  setGridUnitMmY: (mm: number | null) => void;
  setMagnetAnchor: (anchor: MagnetAnchor) => void;
  setLowProfileBase: (enabled: boolean) => void;
  setHeightUnitMm: (mm: number) => void;
  setBaseplateParams: (params: StoredBaseplateParams, gridShift?: GridShiftChange) => void;
  setActiveBaseplate: (designId: BaseplateDesignId | null, params: StoredBaseplateParams) => void;

  // Library cloud-share operations. They wait for the library writes before them.
  setCloudShare: (layoutId: LayoutId, share: CloudShareInfo) => Promise<void>;
  clearCloudShare: (layoutId: LayoutId, deleteTokens: string[]) => Promise<void>;
}

const MutationsContext = createContext<Mutations | null>(null);

// Resolve the live `commandBus` binding at call time. `commandBus` is typed
// non-nullable, but under a chunk-level static-import cycle or a
// stale chunk it can transiently resolve to `undefined`; surfacing that as an
// actionable error beats the cryptic native `TypeError`.
function requireCommandBus(): CommandBus {
  // oxlint-disable-next-line @typescript-eslint/no-unnecessary-condition -- see above: `commandBus` can be undefined at runtime despite its type; the guard is the whole point of this shim
  if (!commandBus) {
    throw new Error(
      'Command bus unavailable — the app likely loaded a stale build. Reload the page to continue.'
    );
  }
  return commandBus;
}

// Live indirection over the `commandBus` binding. The mutations adapter is
// built over this shim, never over a snapshot of `commandBus`, so a transient
// `undefined` at build time can no longer poison the singleton: every method
// re-reads the current binding via `requireCommandBus()`. Reading inside the
// method bodies (not at init) is also why this passes
// `local/no-init-time-imported-call`.
const liveCommandBus: CommandBus = {
  dispatch(command) {
    return requireCommandBus().dispatch(command);
  },
  use(middleware) {
    requireCommandBus().use(middleware);
  },
  resetMiddleware() {
    requireCommandBus().resetMiddleware();
  },
};

// Lazy: building at module init would capture `commandBus` before its
// chunk has evaluated under chunk-level static-import cycles,
// so every mutation would close over `undefined` and throw on dispatch.
let cqrsMutationsSingleton: Mutations | null = null;
function getCqrsMutations(): Mutations {
  cqrsMutationsSingleton ??= createCqrsMutations(liveCommandBus);
  return cqrsMutationsSingleton;
}

/**
 * Hook to access mutations.
 * Returns context mutations if in a provider, otherwise CQRS mutations directly.
 */
export function useMutations(): Mutations {
  const context = useContext(MutationsContext);
  return context ?? getCqrsMutations();
}

/**
 * Provider for mutations context.
 * Used to provide mutations through React context for collab mode compatibility.
 */
export function LocalMutationsProvider({ children }: { children: ReactNode }) {
  const mutations = useMemo<Mutations>(() => getCqrsMutations(), []);

  return <MutationsContext.Provider value={mutations}>{children}</MutationsContext.Provider>;
}

export { MutationsContext };
