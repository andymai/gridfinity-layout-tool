/**
 * Custom Bin Registry - Lightweight localStorage index of saved bin designs.
 *
 * The Layout Planner reads this synchronously to populate its "Custom Bins"
 * palette without loading full design params from IndexedDB.
 *
 * Registry is updated whenever the Bin Designer saves or deletes a design.
 */

import type { DesignId, DesignSlantFacts, DesignSplitGridFacts } from '@/core/types';
import { binFootFacts, type SplitFootCellsParams } from '@/shared/utils/splitFootCells';
import { isSplitMode, type SplitMode } from '@/shared/utils/splitPositions';
import { CONSTRAINTS } from '@/core/constants';
import type { ItemEnvelope, ItemKind } from '@/shared/types/item';
import type { AssemblyStructure } from '@/shared/types/assembly';
import { assemblyOverhangMm, assemblyRiseMm } from '@/shared/types/assemblyPlacement';
import { GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';
import type { Result } from '@/core/result';
import type { StorageError } from '@/core/result/errors';
import { isOk, ok } from '@/core/result';
import { saveToLocalStorage, loadFromLocalStorage } from '@/core/storage/backends/localStorage';
import {
  assembledHeight,
  hasSeatedLid,
  type AssembledHeightSource,
} from '@/shared/printSettings/assembledHeight';
import { trayNestMm } from '@/shared/utils/binDimensions';
import { planKnifeRest } from '@/shared/utils/knifeRestPlan';
import { migrateSlant, slantBlocker } from '@/shared/utils/slantPlan';
import type { SeatedLidFacts } from '@/shared/utils/linkedRise';
import { hasOverhang, resolveOverhang } from '@/shared/utils/overhang';
import { isPartialMask } from '@/shared/utils/cellMask';
import { wellFormedCellMask } from '@/shared/utils/binShape';
import type { CellMask } from '@/shared/utils/cellMask';
import type { BinParams, SavedDesign } from '../types';
import { isSocketlessBase, resolveTrayBottomConfig } from '../types/base';
import { isHingeLid, resolveLidPlateThickness } from '../types/lid';
import { migrateParams } from '../constants/paramMigration';
import { designFootprint } from '../utils/designKind';

const REGISTRY_KEY = 'gridfinity-custom-bins-v1';

/** Subscribers notified when the registry changes */
const subscribers = new Set<() => void>();

/** Subscribe to registry changes. Returns unsubscribe function. */
export function subscribeToRegistry(callback: () => void): () => void {
  subscribers.add(callback);
  return () => subscribers.delete(callback);
}

/** Notify all subscribers that registry has changed */
function notifySubscribers(): void {
  subscribers.forEach((cb) => cb());
}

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
  /** How far a tray base sinks below the rim of the bin it caps. */
  readonly trayNestMm?: number;
  /**
   * Whether the base has no socket. Such a design does not seat in a baseplate,
   * and only a tray base sinks into a bin below it.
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

/** The foot's layout (half-cell sides, half sockets) and a custom shape's cells. */
export function registryEdgeFields(params: {
  readonly fractionalEdgeX?: 'start' | 'end';
  readonly fractionalEdgeY?: 'start' | 'end';
  readonly fractionalEdgeManualX?: boolean;
  readonly fractionalEdgeManualY?: boolean;
  readonly base?: { readonly halfSockets?: boolean };
  readonly cellMask?: CellMask;
}): Pick<
  CustomBinRef,
  | 'fractionalEdgeX'
  | 'fractionalEdgeY'
  | 'fractionalEdgeManualX'
  | 'fractionalEdgeManualY'
  | 'halfSockets'
  | 'cellMask'
> {
  const mask = params.cellMask;
  return {
    fractionalEdgeX: params.fractionalEdgeX,
    fractionalEdgeY: params.fractionalEdgeY,
    fractionalEdgeManualX: params.fractionalEdgeManualX,
    fractionalEdgeManualY: params.fractionalEdgeManualY,
    halfSockets: params.base?.halfSockets,
    cellMask: isPartialMask(mask)
      ? { cols: mask.cols, rows: mask.rows, cells: [...mask.cells] }
      : undefined,
  };
}

function seatedLidFacts(params: AssembledHeightSource): SeatedLidFacts {
  const { lid } = params;
  const hinged = isHingeLid(lid);
  const unhinged = hinged
    ? { ...params, lid: { ...lid, attachment: 'clickRails' as const } }
    : params;
  return {
    ...(hinged ? { hinged } : {}),
    ...(lid.stackableTop ? { stackableTop: true } : {}),
    plateMm: resolveLidPlateThickness(unhinged),
    extraHeightMm: lid.extraHeightMm,
    ...(lid.heightUnits !== undefined ? { heightUnits: lid.heightUnits } : {}),
  };
}

function traySkirtFacts(
  params: AssembledHeightSource
): Pick<CustomBinRef, 'trayExtraHeightMm' | 'nestingMagnetMm' | 'raisedTrayMagnetMm'> {
  if (params.base.style !== 'lid') return {};
  const tray = resolveTrayBottomConfig(params.base.trayBottom, params.lid.retentionMagnet);
  const { extraHeightMm: trayExtraHeightMm, retentionMagnet } = tray;
  if (tray.attachment !== 'magnetic' || isPartialMask(params.cellMask))
    return { trayExtraHeightMm };
  return tray.floorAtBed
    ? { trayExtraHeightMm, nestingMagnetMm: retentionMagnet.depth }
    : { trayExtraHeightMm, raisedTrayMagnetMm: retentionMagnet.depth };
}

/** What a linked bin adds to the drawer's height. */
export function registryHeightFields(
  params: AssembledHeightSource
): Pick<
  CustomBinRef,
  | 'assembledRiseMm'
  | 'lowProfileRiseDeltaMm'
  | 'riseHeightUnits'
  | 'seatedLid'
  | 'trayExtraHeightMm'
  | 'nestingMagnetMm'
  | 'raisedTrayMagnetMm'
  | 'trayNestMm'
  | 'socketless'
  | 'hasLip'
> {
  const standard = { ...params, base: { ...params.base, lowProfile: undefined } };
  const rise = assembledHeight(standard).totalMm;
  // A bin with a lid has no pull tab, so without its lid it must not gain one.
  const body = { ...standard, lid: { ...standard.lid, enabled: false }, pullTab: undefined };
  const open = hasSeatedLid(standard) ? body : standard;
  const measured =
    open.base.style === 'lid' ? { ...open, base: { ...open.base, style: 'flat' as const } } : open;
  const taller = { ...measured, heightUnitMm: params.heightUnitMm + 1 };
  const growthMm = assembledHeight(taller).totalMm - assembledHeight(measured).totalMm;
  const riseHeightUnits = Math.round(growthMm * 1e6) / 1e6;
  const lowRise = assembledHeight({
    ...params,
    base: { ...params.base, lowProfile: true },
  }).totalMm;
  return {
    assembledRiseMm: rise,
    ...(Math.abs(rise - lowRise) > 1e-6 ? { lowProfileRiseDeltaMm: rise - lowRise } : {}),
    ...(riseHeightUnits !== params.height ? { riseHeightUnits } : {}),
    ...(hasSeatedLid(standard) ? { seatedLid: seatedLidFacts(standard) } : {}),
    ...traySkirtFacts(standard),
    ...(standard.base.style === 'lid' ? { trayNestMm: trayNestMm(standard) } : {}),
    socketless: isSocketlessBase(params.base.style),
    hasLip: params.base.stackingLip,
  };
}

/**
 * Project the companion handle-rest footprint out of a full `BinParams`.
 * Spread wherever {@link registryHeightFields} is, so the layout's paired
 * placement never drifts from what the design would actually generate.
 */
export function registryKnifeRestFields(params: BinParams): Pick<CustomBinRef, 'knifeRest'> {
  const plan = planKnifeRest(params);
  if (!plan || plan.style !== 'companion') return { knifeRest: undefined };
  return {
    knifeRest: {
      side: plan.side,
      alongU: plan.alongU,
      crossU: plan.crossU,
      heightU: plan.heightUnits,
      gapMm: plan.gapMm,
    },
  };
}

/** What the layout needs to know to lean the design, or to keep it upright. */
export function registrySlantFields(params: BinParams): Pick<CustomBinRef, 'slant'> {
  const config = migrateSlant(params.slant);
  const extraWallMm = Math.max(0, params.extraWallHeightMm ?? 0);
  const facts: DesignSlantFacts = {
    ...(config ? { config } : {}),
    ...(slantBlocker(params) !== null ? { blocked: true as const } : {}),
    ...(params.base.tile === true && !isSocketlessBase(params.base.style)
      ? { baseOnly: true as const }
      : {}),
    ...(extraWallMm > 0 ? { extraWallMm } : {}),
    ...(params.gridUnitMm !== CONSTRAINTS.GRID_UNIT_MM_DEFAULT
      ? { gridUnitMm: params.gridUnitMm }
      : {}),
    ...(params.gridUnitMmY !== undefined ? { gridUnitMmY: params.gridUnitMmY } : {}),
    ...(params.heightUnitMm !== CONSTRAINTS.HEIGHT_UNIT_MM_DEFAULT
      ? { heightUnitMm: params.heightUnitMm }
      : {}),
  };
  return { slant: Object.keys(facts).length > 0 ? facts : undefined };
}

/**
 * The design's own overhang. Suppressed for a partial cell mask, matching
 * `deriveDimensions`: a custom shape defines its own footprint and the overhang
 * does not apply.
 */
export function registryOverhangFields(
  params: Pick<BinParams, 'overhang' | 'cellMask'>
): Pick<CustomBinRef, 'overhangMm'> {
  const o = resolveOverhang(isPartialMask(params.cellMask) ? undefined : params.overhang);
  if (!hasOverhang(o)) return { overhangMm: undefined };
  return { overhangMm: { left: o.left, right: o.right, front: o.front, back: o.back } };
}

/** How the design splits to fit a print bed. */
export function registrySplitFields(
  params: SplitFootCellsParams & Pick<BinParams, 'splitToFitBed'>
): Pick<CustomBinRef, 'splitToFitBed' | 'splitGrid' | 'splitMode'> {
  return {
    splitToFitBed: params.splitToFitBed === false ? false : undefined,
    splitGrid: binFootFacts(params),
    splitMode: params.splitMode,
  };
}

/**
 * Project the fields a Workshop assembly's registry entry carries out of its
 * envelope + structure — the assembly counterpart of
 * {@link registryHeightFields} + {@link registryOverhangFields}. `hasLip` is
 * always false (a holder's parts stand proud of a plate with no lip), so the
 * ceiling charges the full rise with no junction credit; parts placed past the
 * plate edge surface as `overhangMm` so print-bed fit sees the real extent.
 */
export function registryAssemblyFields(
  envelope: ItemEnvelope,
  structure: AssemblyStructure
): Pick<CustomBinRef, 'kind' | 'assembledRiseMm' | 'socketless' | 'hasLip' | 'overhangMm'> {
  const socketAndFloorMm = GRIDFINITY_SPEC.SOCKET_HEIGHT + structure.base.floorThickness;
  return {
    kind: 'assembly',
    assembledRiseMm: assemblyRiseMm(structure, socketAndFloorMm, {
      w: envelope.width * envelope.gridUnitMm,
      d: envelope.depth * envelope.gridUnitMm,
    }),
    socketless: false,
    hasLip: false,
    overhangMm: assemblyOverhangMm(structure, {
      w: envelope.width * envelope.gridUnitMm,
      d: envelope.depth * envelope.gridUnitMm,
    }),
  };
}

export function registryAssemblyEntry(design: RegistrySource): CustomBinRef | null {
  if (!design.envelope || design.structure?.kind !== 'assembly') return null;
  const { width, depth, height } = designFootprint(design);
  return {
    id: design.id,
    name: design.name,
    width,
    depth,
    height,
    ...registryEdgeFields({}),
    ...registryAssemblyFields(design.envelope, design.structure),
    updatedAt: design.updatedAt,
  };
}

/** What an entry is built from: a saved design, or one whose newest params are not stored yet. */
export type RegistrySource = Pick<
  SavedDesign,
  'id' | 'name' | 'updatedAt' | 'params' | 'kind' | 'envelope' | 'structure'
>;

/**
 * Put a design in the layout's registry. The only way an entry is written, so
 * every one carries all the facts that the layout reads. A fact that a writer
 * leaves out changes the layout: an entry with no cell mask turns each linked
 * bin into a rectangle.
 *
 * Pass the design that a write returns, not params read before an async step,
 * which a save or sync pull may have replaced meanwhile.
 */
export function registerDesign(design: RegistrySource): Result<void, StorageError> {
  const entry = registryParamsEntry(design) ?? registryItemEntry(design);
  return entry ? upsertRegistryEntry(entry) : ok(undefined);
}

/** The registry entry for a parametric bin, or `null` for any other kind. */
export function registryParamsEntry(design: RegistrySource): CustomBinRef | null {
  const { params } = design;
  if (!params) return null;
  return {
    id: design.id,
    name: design.name,
    width: params.width,
    depth: params.depth,
    height: params.height,
    ...registryEdgeFields(params),
    ...registryHeightFields(params),
    ...registryOverhangFields(params),
    ...registrySplitFields(params),
    ...registrySlantFields(params),
    ...registryKnifeRestFields(params),
    updatedAt: design.updatedAt,
  };
}

/** The registry entry for a Workshop assembly or an imported mesh, or `null` for any other kind. */
export function registryItemEntry(design: RegistrySource): CustomBinRef | null {
  if (!design.envelope || design.structure?.kind !== 'importedMesh') {
    return registryAssemblyEntry(design);
  }
  const { width, depth, height } = designFootprint(design);
  return {
    id: design.id,
    name: design.name,
    width,
    depth,
    height,
    kind: 'importedMesh',
    ...registryEdgeFields({}),
    updatedAt: design.updatedAt,
  };
}

/**
 * Validate one raw localStorage entry and project it onto the `CustomBinRef`
 * shape. Returns `null` for anything that does not match so malformed or
 * legacy records are dropped rather than trusted. Building the object
 * explicitly also discards the legacy `thumbnail` field (and any other extra
 * keys) without copying them into the in-memory registry.
 */
function parseEntry(raw: unknown): CustomBinRef | null {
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
    trayNestMm: savedTrayNestMm,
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
    ...(typeof savedTrayNestMm === 'number' && savedTrayNestMm >= 0
      ? { trayNestMm: savedTrayNestMm }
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

/**
 * Retrieve the saved custom bin registry from localStorage.
 *
 * @returns The array of saved `CustomBinRef` entries; returns an empty array if no registry is stored, the stored value is not a valid array, or reading/parsing fails. Malformed entries are dropped individually.
 */
export function loadRegistry(): CustomBinRef[] {
  const result = loadFromLocalStorage<unknown>(REGISTRY_KEY);
  if (!isOk(result) || !result.value) return [];
  if (!Array.isArray(result.value)) return [];

  return result.value.map(parseEntry).filter((entry): entry is CustomBinRef => entry !== null);
}

/**
 * Persist the provided registry array to localStorage, replacing any previously stored registry.
 *
 * Returns Result with StorageError if storage is full or unavailable.
 *
 * @param refs - The list of `CustomBinRef` objects to store as the full registry
 */
function saveRegistry(refs: CustomBinRef[]): Result<void, StorageError> {
  return saveToLocalStorage(REGISTRY_KEY, refs);
}

/**
 * Replace or add one entry as given. App code calls {@link registerDesign},
 * which builds a whole entry.
 */
export function upsertRegistryEntry(ref: CustomBinRef): Result<void, StorageError> {
  const refs = loadRegistry();
  const idx = refs.findIndex((r) => r.id === ref.id);
  if (idx >= 0) {
    refs[idx] = ref;
  } else {
    refs.push(ref);
  }
  const result = saveRegistry(refs);
  notifySubscribers();
  return result;
}

/**
 * Bring the entries of the given designs up to date with their params, which
 * may be stored ones from before a field existed. One registry write, only when
 * some entry differs. A design the registry does not know stays out of it.
 */
export function refreshRegistryEntries(
  designs: readonly { readonly id: string; readonly params: BinParams }[]
): Result<void, StorageError> {
  const stored = new Map(designs.map((d) => [d.id, d.params]));
  const refs = loadRegistry();
  const next = refs.map((ref) => {
    const params = stored.get(ref.id);
    if (!params) return ref;
    const { id, name, updatedAt } = ref;
    const fresh = registryParamsEntry({ id, name, updatedAt, params: migrateParams(params) });
    return fresh === null || sortedJson(fresh) === sortedJson(ref) ? ref : fresh;
  });
  if (next.every((ref, i) => ref === refs[i])) return ok(undefined);
  const result = saveRegistry(next);
  notifySubscribers();
  return result;
}

function sortedJson(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)))
      : v
  );
}

/**
 * Change an entry's name and nothing else, for a writer that holds no geometry
 * for the design. `updatedAt` stays as stored on purpose: it keys the linked
 * mesh caches, and a rename leaves the mesh as it was.
 */
export function renameRegistryEntry(id: string, name: string): Result<void, StorageError> {
  const refs = loadRegistry();
  if (!refs.some((r) => r.id === id)) return ok(undefined);
  const result = saveRegistry(refs.map((r) => (r.id === id ? { ...r, name } : r)));
  notifySubscribers();
  return result;
}

/**
 * Removes the registry entry with the given id.
 *
 * If no entry matches `id`, the registry is unchanged.
 * Returns Result with StorageError if persistence fails.
 *
 * @param id - The identifier of the design to remove
 */
export function removeRegistryEntry(id: string): Result<void, StorageError> {
  const refs = loadRegistry().filter((r) => r.id !== id);
  const result = saveRegistry(refs);
  notifySubscribers();
  return result;
}

/**
 * Replace the stored custom bin registry with the provided list of references.
 *
 * Returns Result with StorageError if persistence fails.
 *
 * @param refs - Array of CustomBinRef objects to persist as the new registry
 */
export function rebuildRegistry(refs: CustomBinRef[]): Result<void, StorageError> {
  const result = saveRegistry(refs);
  notifySubscribers();
  return result;
}
