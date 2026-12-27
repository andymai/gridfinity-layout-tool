import type { DesignId, DesignSlantFacts, DesignSplitGridFacts } from '@/core/types';
import type { ItemKind } from '@/shared/types/item';
import { wellFormedCellMask } from '@/shared/utils/binShape';
import type { CellMask } from '@/shared/utils/cellMask';
import { isPartialMask } from '@/shared/utils/cellMask';
import type { SeatedLidFacts } from '@/shared/utils/linkedRise';
import { migrateSlant } from '@/shared/utils/slantPlan';
import { isSplitMode, type SplitMode } from '@/shared/utils/splitPositions';

/** Lightweight reference to a saved bin design (for planner palette) */
export interface CustomBinRef {
  readonly id: DesignId;
  readonly name: string;
  /** Grid units width */
  readonly width: number;
  /** Grid units depth */
  readonly depth: number;
  /** Height units */
  readonly height: number;
  /**
   * Fractional-edge orientation carried so the layout planner / bin inspector
   * can flag a drawer mismatch without loading the full design.
   * Optional: older registry entries omit them until the design is re-saved.
   */
  readonly fractionalEdgeX?: 'start' | 'end';
  readonly fractionalEdgeY?: 'start' | 'end';
  readonly fractionalEdgeManualX?: boolean;
  readonly fractionalEdgeManualY?: boolean;
  /**
   * Half-socket base, carried for the same reason as the edges: such a bin is
   * built from uniform 0.5-unit cells, so its fractional edge has no geometric
   * effect and must not be flagged as mismatched (...).
   * Optional — entries saved before this omit it until the design is re-saved.
   */
  readonly halfSockets?: boolean;
  /**
   * The design's custom shape, in its own frame. A bin linked to the design
   * takes a copy (`Bin.cellMask`), so a layout can place it by its cells.
   * Absent for a rectangle and on an entry saved before the field.
   */
  readonly cellMask?: CellMask;
  /**
   * Item kind of the design; absent = parametric bin (pre-kind registry
   * entries and every bin save omit it). `importedMesh` designs are immutable
   * meshes — the planner/inspector use this to suppress resize affordances.
   */
  readonly kind?: ItemKind;
  /**
   * `assembledHeight(...).totalMm` without a plate: how far this design stands
   * above whatever it lands on, lid and all. Carried for the same reason as the
   * fractional edges — the layout's drawer-ceiling check runs in a selector and
   * cannot await the full params out of IndexedDB. Absent on entries saved
   * before it, which the ceiling measures as a plain bin.
   */
  readonly assembledRiseMm?: number;
  /**
   * How much lower {@link assembledRiseMm} reads inside a low-profile layout,
   * which regenerates the design on the shorter foot. Only a base-only bin and
   * a lid stack grid change height that way, so it is absent for everything
   * else. The rise above is always the standard-foot figure.
   */
  readonly lowProfileRiseDeltaMm?: number;
  /**
   * How many height units {@link assembledRiseMm} grows with, without its lid,
   * so a layout with another unit can tell the rise there. Absent where that is
   * the height.
   */
  readonly riseHeightUnits?: number;
  /** A lid on the rim, whose height does not follow the unit evenly. */
  readonly seatedLid?: SeatedLidFacts;
  /**
   * The extra height of a tray base. The skirt under it does not follow the unit
   * evenly, so {@link riseHeightUnits} leaves it out.
   */
  readonly trayExtraHeightMm?: number;
  /** The magnet depth of a nesting base that holds magnets. Its skirt holds them. */
  readonly nestingMagnetMm?: number;
  /** The same of a raised tray base, whose bosses end a little higher. */
  readonly raisedTrayMagnetMm?: number;
  /**
   * Whether the base has no socket. Such a design neither nests into the bin
   * below nor seats in a baseplate, so it stands on whatever is under it.
   */
  readonly socketless?: boolean;
  /**
   * Whether the design keeps its stacking lip. A bin stacked on a lipless
   * design has nothing to settle into, so the junction credit is the
   * SUPPORTER's to grant — the upper bin's socket alone earns nothing.
   * Absent on entries saved before the field; the ceiling assumes a lip then,
   * which errs toward reporting the column shorter (the pre-field behaviour).
   */
  readonly hasLip?: boolean;
  /**
   * Companion handle-rest footprint for a knife-block design, so the layout
   * can place (and keep) the paired rest bin without loading the full params
   * out of IndexedDB. Absent = the design has no companion rest.
   */
  readonly knifeRest?: {
    readonly side: 'front' | 'back' | 'left' | 'right';
    /** Along the knife axis, grid units. */
    readonly alongU: number;
    /** Across the knives, grid units (matches the block's cross size). */
    readonly crossU: number;
    /** Rest body height in Gridfinity height units. */
    readonly heightU: number;
    /** Free drawer space between block face and rest (mm). */
    readonly gapMm: number;
  };
  /**
   * Per-side millimetres the design's own body extends past its grid
   * footprint, already resolved outward-only. Carried for the same reason as
   * {@link assembledRiseMm}: "does this bin fit the print bed" is asked in
   * synchronous selectors that cannot await full params out of IndexedDB, and
   * an overhang grows the part in mm without changing a single grid unit — so
   * a design whose units fit can still be far too wide to print.
   *
   * A PLACED bin's own overhang (`extendToMargin`, "Expand to Fit") takes
   * precedence over this; see `resolveBinOverhang`, whose third tier this is.
   * Absent = no overhang, or an entry saved before the field.
   */
  readonly overhangMm?: {
    readonly left: number;
    readonly right: number;
    readonly front: number;
    readonly back: number;
  };
  /**
   * What the layout needs to reserve a placed bin's end support, which it
   * checks synchronously, without the full params. Absent = an upright design
   * that could take a placed slant and has no extra wall, or an entry saved
   * before the field.
   */
  readonly slant?: DesignSlantFacts;
  /**
   * `false` when the design turns splitting off, so the layout keeps a placed
   * bin larger than the bed whole, as the export does. Absent = it splits.
   */
  readonly splitToFitBed?: false;
  /**
   * The foot facts the layout needs to cut a placed bin along grid lines where
   * the export does. Written for every parametric design, whatever its mode,
   * because the app default can turn grid lines on after the save. Absent on an
   * entry saved before the field: such a bin cuts equal pieces.
   */
  readonly splitGrid?: DesignSplitGridFacts;
  /** The design's own split mode. Absent = it follows the app default. */
  readonly splitMode?: SplitMode;
  /** ISO timestamp of last update */
  readonly updatedAt: string;
}

/**
 * Validate one raw localStorage entry and project it onto the `CustomBinRef`
 * shape. Returns `null` for anything that does not match so malformed or
 * legacy records are dropped rather than trusted. Building the object
 * explicitly also discards the legacy `thumbnail` field (and any other extra
 * keys) without copying them into the in-memory registry.
 */
export function parseEntry(raw: unknown): CustomBinRef | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const {
    id,
    name,
    width,
    depth,
    height,
    updatedAt,
    fractionalEdgeX,
    fractionalEdgeY,
    fractionalEdgeManualX,
    fractionalEdgeManualY,
    halfSockets,
    kind,
    assembledRiseMm,
    lowProfileRiseDeltaMm,
    riseHeightUnits,
    seatedLid,
    trayExtraHeightMm,
    nestingMagnetMm,
    raisedTrayMagnetMm,
    socketless,
    hasLip,
    knifeRest,
    overhangMm,
    slant,
    splitToFitBed,
    splitGrid,
    splitMode,
    cellMask,
  } = raw as Record<string, unknown>;
  if (
    typeof id !== 'string' ||
    typeof name !== 'string' ||
    typeof width !== 'number' ||
    typeof depth !== 'number' ||
    typeof height !== 'number' ||
    typeof updatedAt !== 'string'
  ) {
    return null;
  }
  const edge = (v: unknown): 'start' | 'end' | undefined =>
    v === 'start' || v === 'end' ? v : undefined;
  const edgeX = edge(fractionalEdgeX);
  const edgeY = edge(fractionalEdgeY);
  return {
    id: id as DesignId,
    name,
    width,
    depth,
    height,
    ...(edgeX ? { fractionalEdgeX: edgeX } : {}),
    ...(edgeY ? { fractionalEdgeY: edgeY } : {}),
    ...(typeof fractionalEdgeManualX === 'boolean' ? { fractionalEdgeManualX } : {}),
    ...(typeof fractionalEdgeManualY === 'boolean' ? { fractionalEdgeManualY } : {}),
    ...(typeof halfSockets === 'boolean' ? { halfSockets } : {}),
    ...(kind === 'bin' || kind === 'toolRack' || kind === 'importedMesh' || kind === 'assembly'
      ? { kind }
      : {}),
    ...(typeof assembledRiseMm === 'number' &&
    Number.isFinite(assembledRiseMm) &&
    assembledRiseMm > 0
      ? { assembledRiseMm }
      : {}),
    // A shorter foot can only lower a rise, and never by all of it.
    ...(typeof lowProfileRiseDeltaMm === 'number' &&
    Number.isFinite(lowProfileRiseDeltaMm) &&
    lowProfileRiseDeltaMm > 0 &&
    typeof assembledRiseMm === 'number' &&
    lowProfileRiseDeltaMm < assembledRiseMm
      ? { lowProfileRiseDeltaMm }
      : {}),
    ...(typeof riseHeightUnits === 'number' && riseHeightUnits >= 0 ? { riseHeightUnits } : {}),
    ...(typeof trayExtraHeightMm === 'number' && trayExtraHeightMm >= 0
      ? { trayExtraHeightMm }
      : {}),
    ...(typeof nestingMagnetMm === 'number' && nestingMagnetMm > 0 ? { nestingMagnetMm } : {}),
    ...(typeof raisedTrayMagnetMm === 'number' && raisedTrayMagnetMm > 0
      ? { raisedTrayMagnetMm }
      : {}),
    ...(() => {
      const facts = parseSeatedLid(seatedLid);
      return facts ? { seatedLid: facts } : {};
    })(),
    ...(typeof socketless === 'boolean' ? { socketless } : {}),
    ...(typeof hasLip === 'boolean' ? { hasLip } : {}),
    ...(splitToFitBed === false ? { splitToFitBed } : {}),
    ...(() => {
      const facts = parseSplitGridFacts(splitGrid);
      return facts ? { splitGrid: facts } : {};
    })(),
    ...(isSplitMode(splitMode) ? { splitMode } : {}),
    ...(() => {
      const mask = wellFormedCellMask(cellMask);
      return isPartialMask(mask) ? { cellMask: mask } : {};
    })(),
    ...(() => {
      if (typeof overhangMm !== 'object' || overhangMm === null) return {};
      const o = overhangMm as Record<string, unknown>;
      const side = (v: unknown): number =>
        typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0;
      const sides = {
        left: side(o.left),
        right: side(o.right),
        front: side(o.front),
        back: side(o.back),
      };
      // An all-zero record is the same as no record; dropping it keeps the
      // "absent = nothing to charge" read at every consumer.
      if (sides.left + sides.right + sides.front + sides.back <= 0) return {};
      return { overhangMm: sides };
    })(),
    ...(() => {
      if (typeof knifeRest !== 'object' || knifeRest === null) return {};
      const kr = knifeRest as Record<string, unknown>;
      const validSide =
        kr.side === 'front' || kr.side === 'back' || kr.side === 'left' || kr.side === 'right';
      const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;
      if (!validSide || !num(kr.alongU) || !num(kr.crossU) || !num(kr.heightU)) return {};
      return {
        knifeRest: {
          side: kr.side as 'front' | 'back' | 'left' | 'right',
          alongU: kr.alongU,
          crossU: kr.crossU,
          heightU: kr.heightU,
          gapMm: typeof kr.gapMm === 'number' && Number.isFinite(kr.gapMm) ? kr.gapMm : 21,
        },
      };
    })(),
    ...(() => {
      const facts = parseSlantFacts(slant);
      return facts ? { slant: facts } : {};
    })(),
    updatedAt,
  };
}

/** All four facts or none: a partial set could not place the cuts. */
function parseSplitGridFacts(raw: unknown): DesignSplitGridFacts | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const { halfSockets, latticeX, latticeY, solid } = raw as Record<string, unknown>;
  const lattice = (v: unknown): v is 'grid' | 'half' => v === 'grid' || v === 'half';
  if (
    typeof halfSockets !== 'boolean' ||
    !lattice(latticeX) ||
    !lattice(latticeY) ||
    typeof solid !== 'boolean'
  ) {
    return undefined;
  }
  return { halfSockets, latticeX, latticeY, solid };
}

function parseSeatedLid(raw: unknown): SeatedLidFacts | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const { hinged, stackableTop, plateMm, extraHeightMm, heightUnits } = raw as Record<
    string,
    unknown
  >;
  if (typeof plateMm !== 'number' || typeof extraHeightMm !== 'number') return undefined;
  return {
    ...(hinged === true ? { hinged } : {}),
    ...(stackableTop === true ? { stackableTop } : {}),
    plateMm,
    extraHeightMm,
    ...(typeof heightUnits === 'number' ? { heightUnits } : {}),
  };
}

function parseSlantFacts(raw: unknown): DesignSlantFacts | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const {
    config: rawConfig,
    blocked,
    baseOnly,
    extraWallMm,
    gridUnitMm,
    gridUnitMmY,
    heightUnitMm,
  } = raw as Record<string, unknown>;
  const config = migrateSlant(rawConfig);
  const positive = (v: unknown): v is number =>
    typeof v === 'number' && Number.isFinite(v) && v > 0;
  const facts: DesignSlantFacts = {
    ...(config ? { config } : {}),
    ...(blocked === true ? { blocked: true as const } : {}),
    ...(baseOnly === true ? { baseOnly: true as const } : {}),
    ...(positive(extraWallMm) ? { extraWallMm } : {}),
    ...(positive(gridUnitMm) ? { gridUnitMm } : {}),
    ...(positive(gridUnitMmY) ? { gridUnitMmY } : {}),
    ...(positive(heightUnitMm) ? { heightUnitMm } : {}),
  };
  return Object.keys(facts).length > 0 ? facts : undefined;
}
