/**
 * Custom Bin Registry - Lightweight localStorage index of saved bin designs.
 *
 * The Layout Planner reads this synchronously to populate its "Custom Bins"
 * palette without loading full design params from IndexedDB.
 *
 * Registry is updated whenever the Bin Designer saves or deletes a design.
 */

import { bodyOverhang } from '@/shared/utils/bodyShape';
import type { DesignSlantFacts } from '@/core/types';
import { binFootFacts, type SplitFootCellsParams } from '@/shared/utils/splitFootCells';
import { CONSTRAINTS } from '@/core/constants';
import type { ItemEnvelope } from '@/shared/types/item';
import type { AssemblyStructure } from '@/shared/types/assembly';
import { assemblyOverhangMm, assemblyRiseMm } from '@/shared/types/assemblyPlacement';
import { GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';
import type { Result } from '@/core/result';
import type { StorageError } from '@/core/result/errors';
import { isOk, ok } from '@/core/result';
import { saveToLocalStorage, loadFromLocalStorage } from '@/core/storage/backends/localStorage';
import { isAppDataCleared } from '@/core/storage/dataCleared';
import {
  assembledHeight,
  hasSeatedLid,
  type AssembledHeightSource,
} from '@/shared/printSettings/assembledHeight';
import { planKnifeRest } from '@/shared/utils/knifeRestPlan';
import { resolveLowFront } from '@/shared/utils/lowFrontPlan';
import { migrateSlant, slantBlocker } from '@/shared/utils/slantPlan';
import type { SeatedLidFacts } from '@/shared/utils/linkedRise';
import { hasOverhang } from '@/shared/utils/overhang';
import { isPartialMask } from '@/shared/utils/cellMask';
import type { CellMask } from '@/shared/utils/cellMask';
import type { BinParams, SavedDesign } from '../types';
import { parseEntry, type CustomBinRef } from './customBinRegistryEntry';
import { noteFootprint } from './earlierFootprints';
import { isSocketlessBase, resolveTrayBottomConfig } from '../types/base';
import { isHingeLid, resolveLidPlateThickness } from '../types/lid';
import { migrateParams, STORED_DESIGN } from '@/features/bin-designer/constants/paramMigration';
import { designFootprint } from '../utils/designKind';

export type { CustomBinRef };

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

/** The design's own overhang, as its body is built with it. */
export function registryOverhangFields(
  params: Pick<BinParams, 'overhang' | 'cellMask'>
): Pick<CustomBinRef, 'overhangMm'> {
  const o = bodyOverhang(params);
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
    lowFront: resolveLowFront(params)?.side,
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
  // Only a clear empties the list, and a save that ends during it must not fill
  // the list again.
  if (refs.length > 0 && isAppDataCleared()) return ok(undefined);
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
    noteFootprint(ref.id, refs[idx], ref);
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
    const migrated = migrateParams(params, STORED_DESIGN);
    const fresh = registryParamsEntry({ id, name, updatedAt, params: migrated });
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
