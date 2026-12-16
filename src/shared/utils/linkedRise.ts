import type { DesignSlantFacts } from '@/core/types';
import { CONSTRAINTS } from '@/core/constants';
import {
  assembledHeight,
  type AssembledHeightSource,
} from '@/shared/printSettings/assembledHeight';
import { DEFAULT_LID_CONFIG, DEFAULT_TRAY_BOTTOM } from '@/shared/types/bin';
import { trayNestMm } from './binDimensions';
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
  readonly trayExtraHeightMm?: number;
  readonly nestingMagnetMm?: number;
  readonly raisedTrayMagnetMm?: number;
  readonly trayNestMm?: number;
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

function bareTray(ref: SavedRise, heightUnitMm: number) {
  const { trayExtraHeightMm, nestingMagnetMm, raisedTrayMagnetMm } = ref;
  if (trayExtraHeightMm === undefined && nestingMagnetMm === undefined) return undefined;
  const magnetMm = nestingMagnetMm ?? raisedTrayMagnetMm;
  const retentionMagnet = {
    ...DEFAULT_LID_CONFIG.retentionMagnet,
    ...(magnetMm === undefined ? {} : { depth: magnetMm }),
  };
  return {
    height: 0,
    heightUnitMm,
    wallThickness: 0,
    base: {
      style: 'lid',
      stackingLip: false,
      magnetDepth: 0,
      trayBottom: {
        ...DEFAULT_TRAY_BOTTOM,
        attachment: magnetMm === undefined ? 'friction' : 'magnetic',
        floorAtBed: nestingMagnetMm !== undefined,
        extraHeightMm: trayExtraHeightMm ?? 0,
        retentionMagnet,
      },
    },
    lid: { ...DEFAULT_LID_CONFIG, retentionMagnet },
  } satisfies AssembledHeightSource;
}

/** How much more of a tray base `measure` finds in the layout's height unit than in its own. */
function trayGrowthMm(
  ref: SavedRise,
  heightUnitMm: number,
  measure: (tray: NonNullable<ReturnType<typeof bareTray>>) => number
): number {
  const saved = bareTray(ref, savedHeightUnitMm(ref));
  const placed = bareTray(ref, heightUnitMm);
  return saved && placed ? measure(placed) - measure(saved) : 0;
}

function savedHeightUnitMm(ref: SavedRise): number {
  return ref.slant?.heightUnitMm ?? CONSTRAINTS.HEIGHT_UNIT_MM_DEFAULT;
}

/**
 * How far a placed tray base sinks below the rim of the bin it caps, in mm.
 * Undefined for another base, and for an entry saved without it.
 */
export function linkedTrayNestMm(ref: SavedRise, heightUnitMm: number): number | undefined {
  if (ref.trayNestMm === undefined || !isRebuiltInLayout(ref)) return undefined;
  return ref.trayNestMm + trayGrowthMm(ref, heightUnitMm, trayNestMm);
}

/**
 * How far a placed design stands above what it lands on, in mm, or undefined
 * for an entry with no rise. Saved in the design's own height unit, and printed
 * in the layout's. The body grows evenly with the unit. A lid and the skirt of a
 * tray base do not: both have a least depth, which magnets can raise, and a
 * hinged lid thickens in steps.
 */
export function linkedRiseMm(
  ref: SavedRise,
  layout: { readonly heightUnitMm: number; readonly lowProfileBase?: boolean }
): number | undefined {
  if (ref.assembledRiseMm === undefined || !isRebuiltInLayout(ref)) return ref.assembledRiseMm;
  const savedUnitMm = savedHeightUnitMm(ref);
  const low = layout.lowProfileBase === true;
  const grownMm = (ref.riseHeightUnits ?? ref.height) * (layout.heightUnitMm - savedUnitMm);
  const skirtGrownMm = trayGrowthMm(
    ref,
    layout.heightUnitMm,
    (tray) => assembledHeight(tray).totalMm
  );
  const riseMm =
    ref.assembledRiseMm + grownMm + skirtGrownMm - (low ? (ref.lowProfileRiseDeltaMm ?? 0) : 0);
  if (ref.seatedLid === undefined) return riseMm;
  const saved = bodyUnderLid(ref.seatedLid, savedUnitMm, low);
  const placed = withSyncedLidHeight(bodyUnderLid(ref.seatedLid, layout.heightUnitMm, low));
  return riseMm - lidAboveRimMm(saved) + lidAboveRimMm(placed);
}
