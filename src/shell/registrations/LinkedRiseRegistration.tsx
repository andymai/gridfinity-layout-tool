import { notifyLinkedExcessChanged, registerLinkedExcessResolver } from '@/shared/utils/collision';
import { linkedStackExcessUnits, stackJunctionMm } from '@/shared/utils/heightUnits';
import { registerLinkedSlantResolver } from '@/shared/utils/placedSlant';
import { registerKeptWholeDesigns } from '@/shared/hooks/useLinkedDesignsKeptWhole';
import { registerLinkedSplitGrids } from '@/shared/hooks/useLinkedDesignSplitGrids';
import type { LinkedSplitGrid } from '@/shared/utils/splitFootCells';
import { loadRegistry, subscribeToRegistry } from '@/features/bin-designer/store/customBinRegistry';
import type { CustomBinRef } from '@/features/bin-designer/store/customBinRegistry';
import { isRebuiltInLayout, linkedRiseMm } from '@/shared/utils/linkedRise';
import { useLayoutStore } from '@/core/store/layout';
import type { Bin, DesignId } from '@/core/types';

/**
 * Composition root wiring the bin-designer registry's assembled-rise data into
 * the collision module's linked-excess resolver, so blocked zones and
 * placement validation charge a linked design's real standing height without a
 * `shared/utils → feature` import. Its slant facts are wired the same way, so
 * placement can reserve a linked bin's end support, and so is its split switch,
 * so the grid and the print list keep whole the bins the export keeps whole.
 *
 * Registration runs at module load (like `DesignStoreRegistration`) so the
 * first render's blocked-zone pass already sees linked excess; the resolver
 * reads lazily, so nothing touches localStorage until collision asks.
 */

let refsById: Map<DesignId, CustomBinRef> | null = null;
let keptWhole: ReadonlySet<DesignId> | null = null;
let splitGrids: ReadonlyMap<DesignId, LinkedSplitGrid> | null = null;
let registryTick = 0;
const changeListeners = new Set<() => void>();

function refs(): Map<DesignId, CustomBinRef> {
  refsById ??= new Map(loadRegistry().map((ref) => [ref.id, ref]));
  return refsById;
}

function invalidate(): void {
  refsById = null;
  keptWhole = null;
  splitGrids = null;
  registryTick += 1;
  notifyLinkedExcessChanged();
  for (const listener of changeListeners) listener();
}

subscribeToRegistry(invalidate);

// The registry subscriber only sees same-tab writes; a design saved in another
// tab arrives as a storage event (same key handling as `useCustomBins`).
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === 'gridfinity-custom-bins-v1' || e.key === null) invalidate();
  });
}

registerLinkedExcessResolver(
  (bin: Bin): number => {
    if (bin.linkedDesignId === undefined) return 0;
    const ref = refs().get(bin.linkedDesignId);
    const { layout } = useLayoutStore.getState();
    const riseMm = ref && linkedRiseMm(ref, layout);
    if (ref === undefined || riseMm === undefined) return 0;
    return linkedStackExcessUnits(
      bin.height,
      layout.heightUnitMm,
      { riseMm, hasLip: ref.hasLip },
      stackJunctionMm(layout.lowProfileBase === true && isRebuiltInLayout(ref))
    );
  },
  (): unknown => {
    const { layout } = useLayoutStore.getState();
    return `${registryTick}:${layout.heightUnitMm}:${layout.lowProfileBase === true}`;
  }
);

registerLinkedSlantResolver((designId) => {
  const ref = refs().get(designId);
  if (!ref) return undefined;
  // Only a parametric bin is rebuilt with a slant; anything else exports as stored.
  if (ref.kind !== undefined && ref.kind !== 'bin') {
    return {
      blocked: true,
      kind: ref.kind,
      width: ref.width,
      depth: ref.depth,
      itemHeight: ref.height,
      ...(ref.overhangMm ? { overhangMm: ref.overhangMm } : {}),
    };
  }
  return {
    ...ref.slant,
    width: ref.width,
    depth: ref.depth,
    height: ref.height,
    flatBase: ref.socketless === true,
    fractionalEdgeX: ref.fractionalEdgeX,
    fractionalEdgeY: ref.fractionalEdgeY,
    cellMask: ref.cellMask,
    ...(ref.overhangMm ? { overhangMm: ref.overhangMm } : {}),
  };
});

// The layout export writes an imported mesh as stored, never cut, so the bed
// fit chips and the print list count it as one piece too.
registerKeptWholeDesigns({
  read: () =>
    (keptWhole ??= new Set(
      [...refs().values()]
        .filter((ref) => ref.splitToFitBed === false || ref.kind === 'importedMesh')
        .map((ref) => ref.id)
    )),
  subscribe: (onChange) => {
    changeListeners.add(onChange);
    return () => changeListeners.delete(onChange);
  },
});

// Only a parametric bin is cut along grid lines; any other kind cuts equal
// pieces whatever the app default says.
registerLinkedSplitGrids({
  read: () =>
    (splitGrids ??= new Map(
      [...refs().values()].flatMap((ref): [DesignId, LinkedSplitGrid][] =>
        ref.splitGrid && (ref.kind === undefined || ref.kind === 'bin')
          ? [
              [
                ref.id,
                {
                  width: ref.width,
                  depth: ref.depth,
                  fractionalEdgeX: ref.fractionalEdgeX,
                  fractionalEdgeY: ref.fractionalEdgeY,
                  splitGrid: ref.splitGrid,
                  mode: ref.splitMode,
                },
              ],
            ]
          : []
      )
    )),
  subscribe: (onChange) => {
    changeListeners.add(onChange);
    return () => changeListeners.delete(onChange);
  },
});

/**
 * Eager mount anchor. Renders nothing; its only job is to keep this module in
 * the shell's import graph so the registration above always runs.
 */
export function LinkedRiseRegistration(): null {
  return null;
}
