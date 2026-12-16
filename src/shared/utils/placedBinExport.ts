import type { Bin, DesignId, Drawer, Layout, OverhangConfig } from '@/core/types';
import {
  layoutUnitsKey,
  unitsForPlacement,
  withLayoutUnits,
} from '@/shared/generation/layoutUnits';
import type { LayoutUnits } from '@/shared/generation/layoutUnits';
import type { BinParams } from '@/shared/types/bin';
import { resolveBinOverhang } from './drawerMargin';
import { overhangKey as resolvedOverhangKey, resolveOverhang } from './overhang';
import { placementCaption, withPlacedTabCaption } from './placedCaption';
import { overhangInDesign, placedSideInDesign } from './placementTurn';
import { normalizeSlant } from './slantPlan';
import { withSyncedWallDraft } from './wallDraft';

export interface PlacementLayout extends LayoutUnits, Pick<Layout, 'baseplateParams'> {
  readonly drawer: Pick<Drawer, 'width' | 'depth'>;
}

/** `turned`: built on the pitches of a quarter turn, so it fits no bin that stands as designed. */
export type PlaceFit = 'extended' | 'slanted' | 'turned';

export interface PlacedBinExport {
  /** The design as this bin prints: its overhang, placed slant and caption, in the layout's units. */
  readonly params: BinParams;
  readonly caption: string | null;
  /** What makes it another part than the design's own, for where the bin stands. */
  readonly placeFits: readonly PlaceFit[];
  /** The same for two bins of one design that print as one file. */
  readonly key: string;
}

export function placedBinExport(
  bin: Bin,
  designParams: BinParams,
  layout: PlacementLayout
): PlacedBinExport {
  const drawerOverhang = resolveBinOverhang(bin, layout.drawer, layout.baseplateParams);
  const overhang = drawerOverhang && overhangInDesign(drawerOverhang, bin, designParams);
  const units = unitsForPlacement(layout, bin, designParams);
  const layoutParams = withLayoutUnits(designParams, units);
  const fitted: BinParams = overhang ? { ...layoutParams, overhang } : layoutParams;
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
  const turned = units !== layout;
  // The synced overhang: two leans that the flare limit makes alike at the design's
  // own height unit can differ at the layout's. The caption is free text, so it comes last.
  const key = `${bin.linkedDesignId ?? ''}|${overhangKey(overhang && params.overhang)}|${placedSlantKey(placed)}|${
    turned ? 'turned' : ''
  }${caption === null ? '' : `|${caption}`}`;
  const placeFits: PlaceFit[] = [
    ...(overhang ? (['extended'] as const) : []),
    ...(placed ? (['slanted'] as const) : []),
    ...(turned ? (['turned'] as const) : []),
  ];
  return { params, caption, placeFits, key };
}

/**
 * The same for two bins that {@link placedBinExport} places alike whatever design they
 * link to, captions apart. For a caller that has not loaded the design yet.
 */
export function placementKey(bin: Bin, layout: PlacementLayout): string {
  const overhang = resolveBinOverhang(bin, layout.drawer, layout.baseplateParams);
  return [
    layoutUnitsKey(layout),
    `${bin.width}x${bin.depth}${bin.halfTurned === true ? ':half' : ''}`,
    overhangKey(overhang),
    draftKey(overhang),
    placedSlantKey(bin.slant),
  ].join('|');
}

/**
 * How many bin files the layout export makes: one for each distinct placed
 * bin of a design with params. The rest half of a knife-block pair ships
 * with its block.
 */
export function countBinExports(
  bins: readonly Bin[],
  paramsOf: (id: DesignId) => BinParams | null,
  layout: PlacementLayout
): number {
  const keys = new Set<string>();
  for (const bin of bins) {
    if (bin.linkedDesignId === undefined || bin.pairRole === 'rest') continue;
    const params = paramsOf(bin.linkedDesignId);
    if (params !== null) keys.add(placedBinExport(bin, params, layout).key);
  }
  return keys.size;
}

function placedSlantKey(slant: Bin['slant']): string {
  return slant ? `${slant.angleDeg}:${slant.side}:${slant.endSupport === true ? 's' : ''}` : '';
}

/** The leans themselves, as the flare they give follows from the design's wall. */
function draftKey(overhang: OverhangConfig | null): string {
  const lean = overhang?.taper?.profile === 'draft' ? overhang.taper.angleDeg : undefined;
  return lean ? [lean.left, lean.right, lean.front, lean.back].join(',') : '';
}

function overhangKey(overhang: OverhangConfig | null | undefined): string {
  return resolvedOverhangKey(resolveOverhang(overhang ?? undefined));
}
