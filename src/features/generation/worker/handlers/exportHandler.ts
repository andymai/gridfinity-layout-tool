/**
 * EXPORT, EXPORT_BASEPLATE, EXPORT_DIVIDERS, and EXPORT_COMBINED message handlers.
 */

import { unwrap, compound, exportSTEP, translate } from 'brepjs';
import type {
  ExportMessage,
  ExportBaseplateMessage,
  ExportBaseplateMarginMessage,
  ExportConnectorKeyMessage,
  ExportConnectorSampleMessage,
  ExportLabelPlatesMessage,
  ExportLabelFitSampleMessage,
  ExportSlideFitSampleMessage,
  ExportDividerFitSampleMessage,
  ExportFitTestMessage,
  ExportDividersMessage,
  ExportCombinedMessage,
  ExportCombinedPayload,
  CombinedCompanion,
  CombinedExportPiece,
} from '../../bridge/types';
import type { BinParams } from '@/shared/types/bin';
import { dividerInterior, slottedHasDividers } from '@/shared/utils/slotMath';
import { exportBin } from '../generators/binGenerator';
import { deriveDimensions } from '../generators/pipeline/context';
import { getLastSolid } from '../generators/shapeCache';
import { exportBaseplate, exportConnectorKey } from '../generators/baseplateGenerator';
import { exportMargin } from '../generators/baseplateMargin';
import { exportConnectorSample } from '../generators/connectorSample';
import { exportLabelPlates } from '../generators/labelPlateBuilder';
import { exportLabelFitSample } from '../generators/labelFitSample';
import { exportDividers, exportDividerPiecesSeparately } from '../generators/dividerExport';
import { buildUniqueDividerPieces } from '../generators/dividerBuilder';
import {
  exportLid,
  exportLidParts,
  exportStackPlate,
  exportStackPlateParts,
} from '../generators/lidOrchestrator';
import { slideLidPlanForParams } from '@/shared/types/bin';
import {
  buildAssembledFeetSolids,
  exportDetachableFeet,
} from '../generators/detachableFeetOrchestrator';
import {
  buildSeatedSlideTray,
  exportSlideTray,
  shouldGenerateSlideTray,
} from '../generators/slideOrchestrator';
import { buildKnifeRestSolid, exportKnifeRest } from '../generators/knifeRestBuilder';
import { knifeRestMatedOffset, planKnifeRest } from '@/shared/utils/knifeRestPlan';
import { exportSlideFitSample } from '../generators/slideFitSample';
import { exportDividerFitSample } from '../generators/dividerFitSample';
import { exportFitTestSlice } from '../generators/fitTestSlice';
import { exportFitTestOutline } from '../generators/fitTestOutline';
import { ensureDesignFonts, ensureFontsLoaded } from '../wasmInstantiator';
import type { FaceGroupData } from '@/shared/types/generation';
import { buildLid, buildStackPlate } from '../generators/lidBuilder';
import { lidAnchorZ } from '../generators/lidConstants';
import { LID_FIT_CLEARANCE, resolveLidCavityExtraMm } from '@/shared/types/bin';
import { hasDetachableFeet, shouldGenerateLid } from '@/shared/types/bin';
import {
  runExport,
  reportProgress,
  classifyExportError,
  extractExportTransferBuffers,
  latchOutOfMemory,
} from './workerContext';
import { buildPlacedSlantSupport, exportSlantSupport } from '../generators/slantSupportBuilder';
import { planSlantSupport } from '@/shared/utils/slantPlan';

export async function handleExport(message: ExportMessage): Promise<void> {
  const payload = message.payload;
  await ensureDesignFonts(payload.params);
  await runExport(
    payload.requestId,
    'EXPORT_RESULT',
    async () => {
      const result = await exportBin(payload.params, payload.format, (p) =>
        reportProgress(payload.requestId, 'merge', p)
      );
      return {
        data: result.data,
        format: payload.format,
        fileName: result.fileName,
        faceGroups: result.faceGroups,
      };
    },
    'Export failed',
    (p) => [p.data],
    classifyExportError
  );
}

export async function handleExportBaseplate(message: ExportBaseplateMessage): Promise<void> {
  const payload = message.payload;
  await runExport(
    payload.requestId,
    'BASEPLATE_EXPORT_RESULT',
    async () => {
      const result = await exportBaseplate(
        payload.params,
        payload.format,
        payload.tolerance,
        payload.angularTolerance
      );
      return { data: result.data, format: payload.format, fileName: result.fileName };
    },
    'Baseplate export failed',
    (p) => [p.data],
    classifyExportError
  );
}

export async function handleExportBaseplateMargin(
  message: ExportBaseplateMarginMessage
): Promise<void> {
  const payload = message.payload;
  await runExport(
    payload.requestId,
    'BASEPLATE_EXPORT_RESULT',
    async () => {
      const result = await exportMargin(
        payload.params,
        payload.margin,
        payload.format,
        payload.tolerance,
        payload.angularTolerance
      );
      return { data: result.data, format: payload.format, fileName: result.fileName };
    },
    'Margin rail export failed',
    (p) => [p.data],
    classifyExportError
  );
}

export async function handleExportConnectorKey(message: ExportConnectorKeyMessage): Promise<void> {
  const payload = message.payload;
  await runExport(
    payload.requestId,
    'BASEPLATE_EXPORT_RESULT',
    async () => {
      const result = await exportConnectorKey(
        payload.params,
        payload.format,
        payload.tolerance,
        payload.angularTolerance
      );
      return { data: result.data, format: payload.format, fileName: result.fileName };
    },
    'Connector key export failed',
    (p) => [p.data],
    classifyExportError
  );
}

export async function handleExportConnectorSample(
  message: ExportConnectorSampleMessage
): Promise<void> {
  const payload = message.payload;
  // INIT loads the eager set, but a font fetch that failed then is only retried
  // when the family is next requested — so re-ensure here, or a stale/missing
  // asset ships a textless tray with no recovery. Mirrors handleGenerate.
  await ensureFontsLoaded(['jetbrains-mono']);
  await runExport(
    payload.requestId,
    'BASEPLATE_EXPORT_RESULT',
    async () => {
      const result = await exportConnectorSample(
        payload.params,
        payload.format,
        payload.tolerance,
        payload.angularTolerance
      );
      return { data: result.data, format: payload.format, fileName: result.fileName };
    },
    'Connector sample export failed',
    (p) => [p.data],
    classifyExportError
  );
}

export async function handleExportLabelPlates(message: ExportLabelPlatesMessage): Promise<void> {
  const payload = message.payload;
  await ensureFontsLoaded([payload.options.textDefaults.font]);
  await runExport(
    payload.requestId,
    'BASEPLATE_EXPORT_RESULT',
    async () => {
      const result = await exportLabelPlates(payload.plates, payload.options, payload.format);
      return {
        data: result.data,
        format: payload.format,
        fileName: result.fileName,
        faceGroups: result.faceGroups,
      };
    },
    'Label plate export failed',
    (p) => [p.data],
    classifyExportError
  );
}

export async function handleExportLabelFitSample(
  message: ExportLabelFitSampleMessage
): Promise<void> {
  const payload = message.payload;
  // Re-ensure the label font, same reason as handleExportConnectorSample.
  await ensureFontsLoaded(['jetbrains-mono']);
  await runExport(
    payload.requestId,
    'BASEPLATE_EXPORT_RESULT',
    async () => {
      const result = await exportLabelFitSample(payload.format, payload.nozzleSizeMm);
      return { data: result.data, format: payload.format, fileName: result.fileName };
    },
    'Label fit sample export failed',
    (p) => [p.data],
    classifyExportError
  );
}

export async function handleExportSlideFitSample(
  message: ExportSlideFitSampleMessage
): Promise<void> {
  const payload = message.payload;
  await runExport(
    payload.requestId,
    'BASEPLATE_EXPORT_RESULT',
    async () => {
      const result = await exportSlideFitSample(payload.format, payload.slide);
      return { data: result.data, format: payload.format, fileName: result.fileName };
    },
    'Slide fit sample export failed',
    (p) => [p.data],
    classifyExportError
  );
}

export async function handleExportDividerFitSample(
  message: ExportDividerFitSampleMessage
): Promise<void> {
  const payload = message.payload;
  await runExport(
    payload.requestId,
    'BASEPLATE_EXPORT_RESULT',
    async () => {
      const result = await exportDividerFitSample(payload.params, payload.format);
      return { data: result.data, format: payload.format, fileName: result.fileName };
    },
    'Divider fit sample export failed',
    (p) => [p.data],
    classifyExportError
  );
}

/**
 * Export the cutout fit test, as the card or as its outline. Either runs a full
 * export-quality generation (both are cut from the real solid), so it takes the
 * bin's own timeout rather than the fixed coupon ceiling.
 */
export async function handleExportFitTest(message: ExportFitTestMessage): Promise<void> {
  const payload = message.payload;
  await ensureDesignFonts(payload.params);
  await runExport(
    payload.requestId,
    'FIT_TEST_EXPORT_RESULT',
    async () => {
      reportProgress(payload.requestId, 'merge', 0);
      const result =
        payload.mode === 'outline'
          ? await exportFitTestOutline(payload.params, payload.format, {
              size: payload.outline,
              bed: payload.bed,
            })
          : await exportFitTestSlice(payload.params, payload.format, {
              thicknessMm: payload.thicknessMm,
              stamp: payload.stamp,
              bed: payload.bed,
            });
      reportProgress(payload.requestId, 'merge', 1);
      return {
        pieces: result.pieces,
        fileName: result.fileName,
        blockedSeams: result.blockedSeams,
      };
    },
    'Fit test export failed',
    extractExportTransferBuffers,
    classifyExportError
  );
}

export async function handleExportDividers(message: ExportDividersMessage): Promise<void> {
  const payload = message.payload;
  await runExport(
    payload.requestId,
    'DIVIDERS_EXPORT_RESULT',
    async () => {
      const result = await exportDividers(payload.params);
      return { data: result.data, fileName: result.fileName };
    },
    'Divider export failed',
    (p) => [p.data],
    classifyExportError
  );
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
  payload: ExportCombinedPayload
): Promise<CompanionExport> {
  const { params, format, tolerance, angularTolerance, bedFit } = payload;
  switch (companion) {
    case 'dividers':
      return {
        pieces: hasRemovableDividers(params)
          ? await exportDividerPiecesSeparately(params, format, tolerance, angularTolerance, bedFit)
          : [],
      };
    case 'lid': {
      if (!shouldGenerateLid(params)) return { pieces: [] };
      const lidParts = bedFit
        ? await exportLidParts(params, format, bedFit, tolerance, angularTolerance)
        : null;
      const lid = lidParts ? null : await exportLid(params, format, tolerance, angularTolerance);
      // The lid comes out grid-less when separateStackPlate is on, because
      // buildLid skips the fuse; the grid then ships as its own piece.
      const plateParts = bedFit
        ? await exportStackPlateParts(params, format, bedFit, tolerance, angularTolerance)
        : null;
      const plate = plateParts
        ? null
        : await exportStackPlate(params, format, tolerance, angularTolerance);
      return {
        pieces: [
          ...(lidParts ?? []),
          ...(lid ? [{ data: lid.data, label: 'lid' }] : []),
          ...(plateParts ?? []),
          ...(plate ? [{ data: plate.data, label: 'lid-baseplate' }] : []),
        ],
        lidFaceGroups: lid?.faceGroups,
      };
    }
    case 'feet':
      return labelled(
        'feet',
        await exportDetachableFeet(params, format, tolerance, angularTolerance)
      );
    case 'slide-tray':
      return labelled(
        'slide-tray',
        await exportSlideTray(params, format, tolerance, angularTolerance)
      );
    case 'knife-rest':
      return labelled(
        'knife-rest',
        await exportKnifeRest(params, format, tolerance, angularTolerance)
      );
    case 'slant-support':
      return labelled(
        'slant-support',
        await exportSlantSupport(params, format, tolerance, angularTolerance)
      );
  }
}

/**
 * Combined bin + dividers export.
 *
 * Returns labeled pieces for the main thread to package per format:
 * - STL: multiple pieces (bin + divider per axis) → main thread ZIPs them
 * - STEP: single compound assembly piece, unless `separatePieces` asks for one
 *   file per part (a split export takes its companions this way)
 * - No dividers: single bin piece (same as regular export)
 */
export async function handleExportCombined(message: ExportCombinedMessage): Promise<void> {
  const { payload } = message;
  const { params, requestId, format, separatePieces, only } = payload;
  await ensureDesignFonts(params);

  await runExport(
    requestId,
    'COMBINED_EXPORT_RESULT',
    async () => {
      if (only) {
        const part = await exportCompanion(only, payload);
        reportProgress(requestId, 'merge', 1);
        return { pieces: part.pieces, format, lidFaceGroups: part.lidFaceGroups };
      }

      // Export the bin first (regenerates solid if needed). exportBin runs
      // at the fixed export tolerance; the explicit `tolerance` /
      // `angularTolerance` from the payload still flow into divider and lid
      // exports below which carry their own tessellation knobs. The bin is the
      // bulk of the work, so map its progress to 0–95% and report 100% once the
      // (fast) divider/lid pieces finish below.
      const binResult = await exportBin(params, format, (p) =>
        reportProgress(requestId, 'merge', p * 0.95)
      );

      // Read from the same list the piece loop below walks, so a part added
      // there cannot take the bin-only return and drop out of the export.
      const companions = COMPANIONS.filter((c) => hasCompanion(c, params));

      if (companions.length === 0) {
        reportProgress(requestId, 'merge', 1);
        return {
          pieces: [{ data: binResult.data, label: 'bin' }] as CombinedExportPiece[],
          format,
          faceGroups: binResult.faceGroups,
        };
      }

      if (format === 'step' && separatePieces !== true) {
        // STEP: create compound assembly of bin + divider solids + lid
        const binSolid = getLastSolid();
        if (!binSolid) throw new Error('Failed to get bin solid for compound assembly');

        const { innerW, innerD } = dividerInterior(params);
        const stepDims = deriveDimensions(params, true);
        const wallHeight = stepDims.wallHeight;
        const hasLip = params.base.stackingLip;

        const hasLid = companions.includes('lid');
        const dividerSolids = companions.includes('dividers')
          ? buildUniqueDividerPieces(params, innerW, innerD, wallHeight, hasLip).map((p) => p.shape)
          : [];
        // Lid is built in lid-local Z (Y=0 = lid floor top). Lift it so the
        // mating cavity (Y = anchorZ, negative) sits on the bin's stacking-lip
        // top, matching the preview's lidGroupZ. `lipTopZ` rather than a local
        // restatement of it: the bin's own magnet posts derive from the same
        // plane, so a second opinion here parts them.
        // try/finally releases divider + lid solids even if compound or
        // exportSTEP throws (binSolid is owned by shapeCache; don't free it).
        // A sliding lid does not mate onto the lip: it hangs in a channel a
        // fixed depth under the WALL top, which is the plane its whole plan is
        // stated against. Its XY placement is already baked into the plate, so
        // the assembly only has to seat it in Z.
        const slidePlan = slideLidPlanForParams(params).geometry;
        const lidZ = slidePlan
          ? stepDims.wallTopZ - slidePlan.plateTopBelowWallTopMm
          : stepDims.lipTopZ -
            lidAnchorZ(params.heightUnitMm, LID_FIT_CLEARANCE, resolveLidCavityExtraMm(params));
        let lidSolid = hasLid ? buildLid(params) : null;
        // Separate baseplate (glue-on) rides on top of the lid floor in the
        // assembly, at the same lift as the lid. buildStackPlate returns null
        // unless the lid opted into separateStackPlate.
        let stackPlateSolid = hasLid ? buildStackPlate(params) : null;
        // Separate solids inside the compound, never fused into the bin — they
        // are pressed on after printing.
        const feetSolids = buildAssembledFeetSolids(params) ?? [];
        // The rest is built in its own print frame, centred on itself, so the
        // assembly has to step it out past the exit wall — left where it is, it
        // would sit inside the block it stands next to.
        const restPlan = companions.includes('knife-rest') ? planKnifeRest(params) : null;
        let restSolid = restPlan ? buildKnifeRestSolid(params, restPlan, true) : null;
        const slantSupportPlan = planSlantSupport(params);
        const supportSolid = slantSupportPlan
          ? buildPlacedSlantSupport(params, slantSupportPlan, true)
          : null;
        const traySolid = companions.includes('slide-tray') ? buildSeatedSlideTray(params) : null;
        try {
          if (lidSolid) {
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
          const blob = unwrap(exportSTEP(assembly));

          reportProgress(requestId, 'merge', 1);
          return {
            pieces: [
              { data: await blob.arrayBuffer(), label: 'assembly' },
            ] as CombinedExportPiece[],
            format,
          };
        } finally {
          for (const d of dividerSolids) d.delete();
          for (const f of feetSolids) f.delete();
          lidSolid?.delete();
          stackPlateSolid?.delete();
          restSolid?.delete();
          supportSolid?.delete();
          traySolid?.delete();
        }
      }

      // STL/3MF (and STEP under `separatePieces`): export bin + dividers + lid
      // as separate labeled pieces. Every companion exporter below already
      // takes the format, so STEP falls through with no special casing.
      const pieces: CombinedExportPiece[] = [{ data: binResult.data, label: 'bin' }];
      let lidFaceGroups: readonly FaceGroupData[] | undefined;
      for (const [index, companion] of COMPANIONS.entries()) {
        try {
          const part = await exportCompanion(companion, payload);
          pieces.push(...part.pieces);
          lidFaceGroups ??= part.lidFaceGroups;
        } catch (e) {
          // The bin is done and its bytes live outside the kernel's heap, so
          // they go back with the parts still to build. The main thread builds
          // each of those on a new worker.
          if (!latchOutOfMemory(e)) throw e;
          const unfinished = COMPANIONS.slice(index).filter((c) => hasCompanion(c, params));
          return { pieces, format, faceGroups: binResult.faceGroups, lidFaceGroups, unfinished };
        }
      }

      reportProgress(requestId, 'merge', 1);
      return { pieces, format, faceGroups: binResult.faceGroups, lidFaceGroups };
    },
    'Combined export failed',
    (p) => p.pieces.map((piece: CombinedExportPiece) => piece.data),
    classifyExportError
  );
}
