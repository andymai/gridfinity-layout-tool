import type {
  Bin,
  DesignId,
  Drawer,
  MagnetAnchor,
  OverhangConfig,
  StoredBaseplateParams,
} from '@/core/types';
import { withLowProfileBase } from '@/shared/generation/lowProfileBase';
import type { BinParams } from '@/shared/types/bin';
import { resolveBinOverhang } from './drawerMargin';
import { overhangKey as resolvedOverhangKey, resolveOverhang } from './overhang';
import { placementCaption, withPlacedTabCaption } from './placedCaption';
import { overhangInDesign, placedSideInDesign } from './placementTurn';
import { normalizeSlant } from './slantPlan';
import { withSyncedWallDraft } from './wallDraft';

export interface PlacementContext {
  readonly drawer: Pick<Drawer, 'width' | 'depth'>;
  readonly baseplate: StoredBaseplateParams | undefined;
  readonly magnetAnchor?: MagnetAnchor;
  readonly lowProfileBase?: boolean;
}

export interface PlacedBinExport {
  /** The design as this bin prints: its overhang, placed slant and caption, and the layout's base. */
  readonly params: BinParams;
  readonly overhang: OverhangConfig | null;
  readonly caption: string | null;
  /** The same for two bins of one design that print as one file. */
  readonly key: string;
}

export function placedBinExport(
  bin: Bin,
  designParams: BinParams,
  { drawer, baseplate, magnetAnchor, lowProfileBase }: PlacementContext
): PlacedBinExport {
  const drawerOverhang = resolveBinOverhang(bin, drawer, baseplate);
  const overhang = drawerOverhang && overhangInDesign(drawerOverhang, bin);
  // The layout's magnet anchor and foot profile override the design's, so the
  // bin mates with the baseplate.
  const layoutParams = withLowProfileBase(designParams, lowProfileBase);
  const fitted: BinParams = overhang
    ? { ...layoutParams, overhang, magnetAnchor }
    : { ...layoutParams, magnetAnchor };
  // A placed slant replaces the design's own, so the last bin of a row can
  // carry the end support its design does not; then the lip goes, as it
  // does for any slanted design. It faces the drawer, so a design that
  // stands turned prints it turned back.
  const placed = bin.slant
    ? { ...bin.slant, side: placedSideInDesign(bin.slant.side, bin, designParams) }
    : bin.slant;
  const slanted = withSyncedWallDraft(
    normalizeSlant(placed ? { ...fitted, slant: placed } : fitted)
  );
  const params = withPlacedTabCaption(slanted, bin.label);
  // Keyed only when the label reaches the mesh, so every other design still
  // ships one file for all its bins.
  const caption = params === slanted ? null : placementCaption(bin.label);
  const key = `${bin.linkedDesignId ?? ''}|${overhangKey(overhang)}|${placedSlantKey(placed)}${
    caption === null ? '' : `|${caption}`
  }`;
  return { params, overhang, caption, key };
}

/**
 * How many bin files the layout export makes: one for each distinct placed
 * bin of a design with params. The rest half of a knife-block pair ships
 * with its block.
 */
export function countBinExports(
  bins: readonly Bin[],
  paramsOf: (id: DesignId) => BinParams | null,
  context: PlacementContext
): number {
  const keys = new Set<string>();
  for (const bin of bins) {
    if (bin.linkedDesignId === undefined || bin.pairRole === 'rest') continue;
    const params = paramsOf(bin.linkedDesignId);
    if (params !== null) keys.add(placedBinExport(bin, params, context).key);
  }
  return keys.size;
}

function placedSlantKey(slant: Bin['slant']): string {
  return slant ? `${slant.angleDeg}:${slant.side}:${slant.endSupport === true ? 's' : ''}` : '';
}

function overhangKey(overhang: OverhangConfig | null): string {
  return resolvedOverhangKey(resolveOverhang(overhang ?? undefined));
}
