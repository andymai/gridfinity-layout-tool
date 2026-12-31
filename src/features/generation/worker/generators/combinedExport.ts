/**
 * The pieces of a combined export: the bin and every companion part it ships
 * with. The worker's EXPORT_COMBINED handler and the server's bin-files
 * function both build them here, so the two cannot drift apart.
 */

import { unwrap, compound, exportSTEP, translate } from 'brepjs';
import type {
  CombinedCompanion,
  CombinedExportPiece,
  ExportCombinedPayload,
} from '../../bridge/types';
import type { BinParams } from '@/shared/types/bin';
import type { FaceGroupData } from '@/shared/types/generation';
import { dividerInterior, slottedHasDividers } from '@/shared/utils/slotMath';
import { BIN_PIECE_LABEL } from '@/shared/generation/exportUtils';
import { paramsFingerprint } from '@/shared/generation/paramsFingerprint';
import { exportBin } from './binGenerator';
import { solidForStep } from './binExporter';
import { generateBin } from './binOrchestrator';
import { deriveDimensions } from './pipeline/context';
import { getLastSolid, isLastSolidReusableFor } from './shapeCache';
import { exportDividerPiecesSeparately } from './dividerExport';
import { buildUniqueDividerPieces } from './dividerBuilder';
import { exportLidPieces } from './lidOrchestrator';
import { slideLidPlanForParams } from '@/shared/utils/slideLidPlanForParams';
import { buildAssembledFeetSolids, exportDetachableFeet } from './detachableFeetOrchestrator';
import {
  buildSeatedSlideTray,
  exportSlideTrayPieces,
  shouldGenerateSlideTray,
} from './slideOrchestrator';
import { buildKnifeRestSolid, exportKnifeRestPieces } from './knifeRestBuilder';
import { knifeRestMatedOffset, planKnifeRest } from '@/shared/utils/knifeRestPlan';
import { buildLid, buildStackPlate } from './lidBuilder';
import { texturedLidSolid } from './lidTexture';
import { EXPORT_ANGULAR_TOLERANCE_RAD, EXPORT_TOLERANCE } from './utils/tolerances';
import { lidAnchorZ } from './lidConstants';
import { LID_FIT_CLEARANCE, resolveLidCavityExtraMm } from '@/shared/types/bin';
import { hasDetachableFeet } from '@/shared/types/bin';
import { shouldGenerateLid } from '@/shared/utils/lidCompatibility';
import { buildPlacedSlantSupport, exportSlantSupport } from './slantSupportBuilder';
import { planSlantSupport } from '@/shared/utils/slantPlan';

export type CombinedExportInput = Omit<ExportCombinedPayload, 'requestId'>;

// A type, not an interface: the worker's runExport takes a Record payload.
export type CombinedExportPieces = {
  readonly pieces: CombinedExportPiece[];
  readonly format: ExportCombinedPayload['format'];
  readonly faceGroups?: readonly FaceGroupData[];
  readonly lidFaceGroups?: readonly FaceGroupData[];
  readonly unfinished?: readonly CombinedCompanion[];
};

export interface CombinedExportOptions {
  /** Progress in [0, 1]. */
  readonly onProgress?: (progress: number) => void;
  /**
   * Whether a companion's error leaves the bin's bytes worth returning with the
   * parts still to build. Without it, every error throws.
   */
  readonly canResumeAfter?: (error: unknown) => boolean;
  /**
   * Throws a kernel trap that a builder caught. Runs after each part, so that
   * a part from a broken kernel is never returned with the good ones.
   */
  readonly throwHiddenTrap?: () => void;
}

/** The parts a combined export builds after the bin, in the order it builds them. */
const COMPANIONS: readonly CombinedCompanion[] = [
  'dividers',
  'lid',
  'feet',
  'slide-tray',
  'knife-rest',
  'slant-support',
];

function hasRemovableDividers(params: BinParams): boolean {
  return params.style === 'slotted' && slottedHasDividers(params.slotConfig);
}

/** Whether the design has `companion`, by the test its exporter starts with. */
function hasCompanion(companion: CombinedCompanion, params: BinParams): boolean {
  switch (companion) {
    case 'dividers':
      return hasRemovableDividers(params);
    case 'lid':
      return shouldGenerateLid(params);
    case 'feet':
      return hasDetachableFeet(params.base);
    case 'slide-tray':
      return shouldGenerateSlideTray(params);
    case 'knife-rest':
      return planKnifeRest(params)?.style === 'companion';
    case 'slant-support':
      return planSlantSupport(params) !== null;
  }
}

interface CompanionExport {
  readonly pieces: readonly CombinedExportPiece[];
  readonly lidFaceGroups?: readonly FaceGroupData[];
}

function labelled(label: string, exported: { readonly data: ArrayBuffer } | null): CompanionExport {
  return { pieces: exported ? [{ data: exported.data, label }] : [] };
}

/** One companion's pieces, or none when the design does not have it. */
async function exportCompanion(
  companion: CombinedCompanion,
  input: CombinedExportInput
): Promise<CompanionExport> {
  const { params, format, tolerance, angularTolerance, bedFit } = input;
  switch (companion) {
    case 'dividers':
      return {
        pieces: hasRemovableDividers(params)
          ? await exportDividerPiecesSeparately(params, format, tolerance, angularTolerance, bedFit)
          : [],
      };
    case 'lid':
      return exportLidPieces(params, format, tolerance, angularTolerance, bedFit);
    case 'feet':
      return labelled(
        'feet',
        await exportDetachableFeet(params, format, tolerance, angularTolerance)
      );
    case 'slide-tray':
      return {
        pieces: await exportSlideTrayPieces(params, format, tolerance, angularTolerance, bedFit),
      };
    case 'knife-rest':
      return {
        pieces: await exportKnifeRestPieces(params, format, tolerance, angularTolerance, bedFit),
      };
    case 'slant-support':
      return labelled(
        'slant-support',
        await exportSlantSupport(params, format, tolerance, angularTolerance)
      );
  }
}

/**
 * The STEP compound of the bin and its companions. The bin is the last solid
 * `exportBin` built, unless another build or a late font replaced it while
 * `exportBin` awaited the bin's bytes.
 */
async function stepAssembly(
  params: BinParams,
  companions: readonly CombinedCompanion[]
): Promise<ArrayBuffer> {
  if (!isLastSolidReusableFor(paramsFingerprint(params))) generateBin(params, undefined, true);
  const cachedSolid = getLastSolid();
  if (!cachedSolid) throw new Error('Failed to get bin solid for compound assembly');
  const { solid: binSolid, owned: ownsBinSolid } = solidForStep(params, cachedSolid);

  const { innerW, innerD } = dividerInterior(params);
  const stepDims = deriveDimensions(params, true);
  const wallHeight = stepDims.wallHeight;
  const hasLip = params.base.stackingLip;

  const hasLid = companions.includes('lid');
  const dividerSolids = companions.includes('dividers')
    ? buildUniqueDividerPieces(params, innerW, innerD, wallHeight, hasLip).map((p) => p.shape)
    : [];
  // `lipTopZ` rather than a local restatement of it: the bin's own magnet posts
  // derive from the same plane, so a second opinion here parts them. A sliding
  // lid hangs in a channel a fixed depth under the WALL top instead, and its XY
  // placement is already baked into the plate.
  const slidePlan = slideLidPlanForParams(params).geometry;
  const lidZ = slidePlan
    ? stepDims.wallTopZ - slidePlan.plateTopBelowWallTopMm
    : stepDims.lipTopZ -
      lidAnchorZ(params.heightUnitMm, LID_FIT_CLEARANCE, resolveLidCavityExtraMm(params));
  let lidSolid = hasLid ? buildLid(params) : null;
  let stackPlateSolid = hasLid ? buildStackPlate(params) : null;
  const feetSolids = buildAssembledFeetSolids(params) ?? [];
  // The rest is built centred on itself, so left where it is it would sit
  // inside the block it stands next to.
  const restPlan = companions.includes('knife-rest') ? planKnifeRest(params) : null;
  let restSolid = restPlan ? buildKnifeRestSolid(params, restPlan, true) : null;
  const slantSupportPlan = planSlantSupport(params);
  const supportSolid = slantSupportPlan
    ? buildPlacedSlantSupport(params, slantSupportPlan, true)
    : null;
  const traySolid = companions.includes('slide-tray') ? buildSeatedSlideTray(params) : null;
  // The cached bin solid is owned by shapeCache, so only a textured copy is freed here.
  try {
    if (lidSolid) {
      const mesher = {
        tolerance: EXPORT_TOLERANCE,
        angularTolerance: EXPORT_ANGULAR_TOLERANCE_RAD,
      };
      const textured = texturedLidSolid(lidSolid, params, false, mesher);
      if (textured !== lidSolid) lidSolid.delete();
      lidSolid = textured;
      const positioned = translate(lidSolid, [0, 0, lidZ]);
      lidSolid.delete();
      lidSolid = positioned;
    }
    if (stackPlateSolid) {
      const positioned = translate(stackPlateSolid, [0, 0, lidZ]);
      stackPlateSolid.delete();
      stackPlateSolid = positioned;
    }
    if (restSolid && restPlan) {
      const offset = knifeRestMatedOffset(params, restPlan);
      const positioned = translate(restSolid, [offset.x, offset.y, 0]);
      restSolid.delete();
      restSolid = positioned;
    }
    const assembly = compound([
      binSolid,
      ...dividerSolids,
      ...(lidSolid ? [lidSolid] : []),
      ...(stackPlateSolid ? [stackPlateSolid] : []),
      ...feetSolids,
      ...(restSolid ? [restSolid] : []),
      ...(supportSolid ? [supportSolid] : []),
      ...(traySolid ? [traySolid] : []),
    ]);
    return await unwrap(exportSTEP(assembly)).arrayBuffer();
  } finally {
    if (ownsBinSolid) binSolid.delete();
    for (const d of dividerSolids) d.delete();
    for (const f of feetSolids) f.delete();
    lidSolid?.delete();
    stackPlateSolid?.delete();
    restSolid?.delete();
    supportSolid?.delete();
    traySolid?.delete();
  }
}

/** Every companion of the design in turn, one labelled piece per part. */
async function exportCompanions(
  input: CombinedExportInput,
  { canResumeAfter, throwHiddenTrap }: CombinedExportOptions
): Promise<Omit<CombinedExportPieces, 'format' | 'faceGroups'>> {
  const pieces: CombinedExportPiece[] = [];
  let lidFaceGroups: readonly FaceGroupData[] | undefined;
  for (const [index, companion] of COMPANIONS.entries()) {
    try {
      const part = await exportCompanion(companion, input);
      throwHiddenTrap?.();
      pieces.push(...part.pieces);
      lidFaceGroups ??= part.lidFaceGroups;
    } catch (e) {
      // The pieces' bytes live outside the kernel's heap, so they go back with
      // the parts still to build.
      if (canResumeAfter?.(e) !== true) throw e;
      const unfinished = COMPANIONS.slice(index).filter((c) => hasCompanion(c, input.params));
      return { pieces, lidFaceGroups, unfinished };
    }
  }
  return { pieces, lidFaceGroups };
}

/**
 * Bin + companion pieces, as labelled bytes:
 * - STL: one piece per part
 * - STEP: one compound assembly piece, unless `separatePieces` asks for one
 *   piece per part
 * - No companions: the bin piece alone
 * - `only`: the pieces of that companion, or of all of them, without the bin
 */
export async function exportCombinedPieces(
  input: CombinedExportInput,
  options: CombinedExportOptions = {}
): Promise<CombinedExportPieces> {
  const { params, format, separatePieces, only } = input;
  const { onProgress, throwHiddenTrap } = options;

  if (only === 'companions') {
    const companions = await exportCompanions(input, options);
    if (!companions.unfinished) onProgress?.(1);
    return { ...companions, format };
  }

  if (only) {
    const part = await exportCompanion(only, input);
    onProgress?.(1);
    return { pieces: [...part.pieces], format, lidFaceGroups: part.lidFaceGroups };
  }

  // exportBin runs at the fixed export tolerance; the payload's tolerances
  // reach only the companions. The bin is the bulk of the work, so it maps to
  // 0–95% of the progress.
  const binResult = await exportBin(params, format, (p) => onProgress?.(p * 0.95));
  throwHiddenTrap?.();

  const binPiece = { data: binResult.data, label: BIN_PIECE_LABEL };

  // Read from the same list `exportCompanions` walks, so a part added there
  // cannot take the bin-only return and drop out of the export.
  const companions = COMPANIONS.filter((c) => hasCompanion(c, params));

  if (companions.length === 0) {
    onProgress?.(1);
    return {
      pieces: [binPiece],
      format,
      faceGroups: binResult.faceGroups,
    };
  }

  if (format === 'step' && separatePieces !== true) {
    const data = await stepAssembly(params, companions);
    onProgress?.(1);
    return { pieces: [{ data, label: 'assembly' }], format };
  }

  const { pieces, ...rest } = await exportCompanions(input, options);
  if (!rest.unfinished) onProgress?.(1);
  return { ...rest, pieces: [binPiece, ...pieces], format, faceGroups: binResult.faceGroups };
}
