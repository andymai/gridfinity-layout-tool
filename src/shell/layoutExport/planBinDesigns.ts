import { STAGING_ID } from '@/core/constants';
import { isOk } from '@/core/result';
import type { Bin, Layout, OverhangConfig } from '@/core/types';
// Deep imports: the bin-designer barrel would pull this lazy code's helpers into the startup chunk.
import { overhangForBin, paramsForBin } from '@/features/bin-designer/utils/paramsForBin';
import type { ParamsForBin } from '@/features/bin-designer/utils/paramsForBin';
import { placedBuildProblem, validateBinParams } from '@/features/bin-designer/utils/validation';
import { DEFAULT_BIN_PARAMS, DESIGNER_CONSTRAINTS } from '@/shared/constants/bin';
import type { BinParams } from '@/shared/types/bin';
import type { CellMask } from '@/shared/utils/cellMask';
import { explicitBinOverhang, resolveBinOverhang } from '@/shared/utils/drawerMargin';
import { edgeForPosition } from '@/shared/utils/fractionalEdge';
import type { LentMargin } from '@/shared/utils/marginLedger';
import { overhangBaseSides, resolveOverhang } from '@/shared/utils/overhang';
import { placedBinExport } from '@/shared/utils/placedBinExport';
import { stableJson } from '@/shared/utils/stableJson';

const NO_OVERHANG: OverhangConfig = { left: 0, right: 0, front: 0, back: 0 };

/** The bins that print from one new design. */
export interface BinDesignGroup {
  /** The same for two plans that need the same design. */
  readonly key: string;
  readonly params: BinParams;
  /** The drawer margin that the design takes from its bins. */
  readonly lent: LentMargin | null;
  /** Each bin takes this shape, with no turn. */
  readonly shape: CellMask | undefined;
  readonly bins: readonly Bin[];
}

export interface BinDesignPlan {
  readonly groups: readonly BinDesignGroup[];
  /** Bins with no design that none can be made for. */
  readonly left: number;
}

type Fitted = Omit<BinDesignGroup, 'key' | 'bins'>;

/** Whether the export makes a file for the bin once it links to the design. */
function prints(bin: Bin, layout: Layout, { params, shape }: ParamsForBin): boolean {
  if (!isOk(validateBinParams(params))) return false;
  const linked = shape ? { ...bin, cellMask: shape, halfTurned: false } : bin;
  return placedBuildProblem(placedBinExport(linked, params, layout).params) === null;
}

function fitBin(bin: Bin, layout: Layout, defaults: BinParams): ParamsForBin | null {
  const { drawer } = layout;
  const placed = bin.layerId !== STAGING_ID;
  const size = {
    width: bin.width,
    depth: bin.depth,
    height: bin.height,
    ...(placed
      ? {
          fractionalEdgeX: edgeForPosition(bin.x, drawer.width, drawer.fractionalEdgeX),
          fractionalEdgeY: edgeForPosition(bin.y, drawer.depth, drawer.fractionalEdgeY),
        }
      : {}),
  };
  // A leaning design can put its end support on the next bin, and a link checks no placement.
  const { slant: _slant, ...upright } = defaults;
  for (const from of [upright, DEFAULT_BIN_PARAMS]) {
    const fitted = paramsForBin(size, bin, layout, from);
    if (prints(bin, layout, fitted)) return fitted;
  }
  return null;
}

/** The margin that the bin extends into, where a design can store it. */
function marginOf(bin: Bin, layout: Layout, fitted: ParamsForBin): OverhangConfig | null {
  // The export gives each bin its own "Expand to Fit" overhang, so the bins can share a plain design.
  if (bin.layerId === STAGING_ID || explicitBinOverhang(bin) !== null) return null;
  const reach = resolveBinOverhang(bin, layout, undefined, fitted.params);
  if (reach === null) return null;
  const sides = Object.values(overhangBaseSides(resolveOverhang(reach)));
  return sides.every((side) => side <= DESIGNER_CONSTRAINTS.MAX_OVERHANG)
    ? overhangForBin(reach, bin, fitted)
    : null;
}

function designFor(bin: Bin, layout: Layout, defaults: BinParams): Fitted | null {
  if (bin.pairRole === 'rest') return null;
  const fitted = fitBin(bin, layout, defaults);
  if (fitted === null) return null;
  const { params, shape } = fitted;
  const written = marginOf(bin, layout, fitted);
  if (written === null) return { params, shape, lent: null };
  const previous = params.overhang ?? NO_OVERHANG;
  return { params: { ...params, overhang: written }, shape, lent: { written, previous } };
}

/** A design without what follows from where its bin stands, which a stashed bin does not have. */
function anywhereKey({ params }: Fitted): string {
  const { fractionalEdgeX: _x, fractionalEdgeY: _y, base, ...rest } = params;
  const { footLatticeX: _fx, footLatticeY: _fy, ...foot } = base;
  return stableJson({ ...rest, base: foot });
}

/** Whether {@link planBinDesigns} has a design to make. */
export const lacksDesigns = (layout: Layout, defaults: BinParams): boolean =>
  layout.bins.some(
    (bin) => bin.linkedDesignId === undefined && designFor(bin, layout, defaults) !== null
  );

/**
 * One plain design for each size of bin that has none. Bins of one size that would print
 * differently where they stand, by a shape, a half cell or a drawer margin, get one each.
 */
export function planBinDesigns(layout: Layout, defaults: BinParams): BinDesignPlan {
  const groups = new Map<string, Fitted & { readonly bins: Bin[] }>();
  let left = 0;
  const unlinked = layout.bins.filter((bin) => bin.linkedDesignId === undefined);
  const stashed = (bin: Bin): boolean => bin.layerId === STAGING_ID;
  // The stash comes last, so its bins join the design of a placed bin.
  for (const bin of [...unlinked.filter((b) => !stashed(b)), ...unlinked.filter(stashed)]) {
    const design = designFor(bin, layout, defaults);
    if (design === null) {
      left += 1;
      continue;
    }
    const joined = stashed(bin)
      ? [...groups.values()].find((group) => anywhereKey(group) === anywhereKey(design))
      : groups.get(stableJson(design.params));
    if (joined) joined.bins.push(bin);
    else groups.set(stableJson(design.params), { ...design, bins: [bin] });
  }
  return { groups: [...groups].map(([key, group]) => ({ ...group, key })), left };
}
