import type { DesignSlantFacts } from '@/core/types';
import { CONSTRAINTS } from '@/core/constants';
import {
  assembledHeight,
  type AssembledHeightSource,
} from '@/shared/printSettings/assembledHeight';
import { DEFAULT_LID_CONFIG, DEFAULT_TRAY_BOTTOM } from '@/shared/types/bin';
import { withSyncedLidHeight } from './lidHeightUnits';

/** The settings that tell how far a seated lid stands above the rim, in any height unit. */
export interface SeatedLidFacts {
  readonly hinged?: true;
  readonly stackableTop?: true;
  /** The plate's thickness before a hinge asks for more, which depends on the height unit. */
  readonly plateMm: number;
  readonly extraHeightMm: number;
  readonly heightUnits?: number;
}

/** What a design's registry entry records about how far it stands above what it lands on. */
export interface SavedRise {
  readonly kind?: string;
  readonly height: number;
  readonly assembledRiseMm?: number;
  readonly lowProfileRiseDeltaMm?: number;
  readonly riseHeightUnits?: number;
  readonly seatedLid?: SeatedLidFacts;
  readonly nestingMagnetMm?: number;
  readonly slant?: Pick<DesignSlantFacts, 'heightUnitMm'>;
}

/** Only a parametric bin is rebuilt in the layout's units and on its foot. */
export function isRebuiltInLayout(ref: Pick<SavedRise, 'kind'>): boolean {
  return ref.kind === undefined || ref.kind === 'bin';
}

function bodyUnderLid(facts: SeatedLidFacts, heightUnitMm: number, lowProfile: boolean) {
  return {
    height: 1,
    heightUnitMm,
    wallThickness: 0,
    base: { style: 'standard', stackingLip: true, magnetDepth: 0, lowProfile },
    lid: {
      ...DEFAULT_LID_CONFIG,
      enabled: true,
      attachment: facts.hinged ? 'hinge' : DEFAULT_LID_CONFIG.attachment,
      stackableTop: facts.stackableTop === true,
      magnetHoles: false,
      tray: { ...DEFAULT_LID_CONFIG.tray, enabled: false },
      topThicknessMm: facts.plateMm,
      extraHeightMm: facts.extraHeightMm,
      heightUnits: facts.heightUnits,
    },
  } satisfies Partial<AssembledHeightSource>;
}

function lidAboveRimMm(source: AssembledHeightSource): number {
  const open = { ...source, lid: { ...source.lid, enabled: false } };
  return assembledHeight(source).totalMm - assembledHeight(open).totalMm;
}

function nestingSkirtMm(magnetMm: number, heightUnitMm: number): number {
  const { retentionMagnet } = DEFAULT_LID_CONFIG;
  return assembledHeight({
    height: 0,
    heightUnitMm,
    wallThickness: 0,
    base: {
      style: 'lid',
      stackingLip: false,
      magnetDepth: 0,
      trayBottom: { ...DEFAULT_TRAY_BOTTOM, attachment: 'magnetic', floorAtBed: true },
    },
    lid: { ...DEFAULT_LID_CONFIG, retentionMagnet: { ...retentionMagnet, depth: magnetMm } },
  }).totalMm;
}

/**
 * How far a placed design stands above what it lands on, in mm, or undefined
 * for an entry with no rise. Saved in the design's own height unit, and printed
 * in the layout's. The body grows evenly with the unit. A lid does not: it can
 * sink below the rim, and a hinged one thickens in steps. Nor does the skirt of
 * a nesting base with magnets, which is never shallower than their pockets.
 */
export function linkedRiseMm(
  ref: SavedRise,
  layout: { readonly heightUnitMm: number; readonly lowProfileBase?: boolean }
): number | undefined {
  if (ref.assembledRiseMm === undefined || !isRebuiltInLayout(ref)) return ref.assembledRiseMm;
  const savedUnitMm = ref.slant?.heightUnitMm ?? CONSTRAINTS.HEIGHT_UNIT_MM_DEFAULT;
  const low = layout.lowProfileBase === true;
  const grownMm = (ref.riseHeightUnits ?? ref.height) * (layout.heightUnitMm - savedUnitMm);
  const skirtGrownMm =
    ref.nestingMagnetMm === undefined
      ? 0
      : nestingSkirtMm(ref.nestingMagnetMm, layout.heightUnitMm) -
        nestingSkirtMm(ref.nestingMagnetMm, savedUnitMm);
  const riseMm =
    ref.assembledRiseMm + grownMm + skirtGrownMm - (low ? (ref.lowProfileRiseDeltaMm ?? 0) : 0);
  if (ref.seatedLid === undefined) return riseMm;
  const saved = bodyUnderLid(ref.seatedLid, savedUnitMm, low);
  const placed = withSyncedLidHeight(bodyUnderLid(ref.seatedLid, layout.heightUnitMm, low));
  return riseMm - lidAboveRimMm(saved) + lidAboveRimMm(placed);
}
