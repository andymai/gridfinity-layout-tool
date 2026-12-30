/**
 * A whole-layout export as one ZIP: the linked bins, their label plates, the
 * baseplate and `manifest.txt`. The app's hook gives it the worker bridge; the
 * server gives it the worker's exports in the same process.
 *
 * Runs bins, then labels, then the baseplate as sequential phases: the single
 * bridge has one export slot.
 */

import { isOk } from '@/core/result';
import type { LabelSheetMode } from '@/core/store';
import type { DesignId, Layout } from '@/core/types';
import { expandPairIds } from '@/shared/utils/binPairs';
import { floorTextBinName } from '@/shared/utils/placedCaption';
import { wholeBinPartsBedFit } from '@/shared/utils/binSplitFit';
import type { ExportFormat, GenerationBridge, WorkerPool } from '@/shared/generation/bridge';
import { hasMeshFault } from '@/shared/generation/meshFault';
import { withSocketNozzle } from '@/shared/generation/socketNozzle';
// Deep imports (not the barrels): this code runs in the lazy layout-export
// chunk and on the server, and the barrels pull in stores and the bridge stack.
import type { ExportResult } from '@/features/generation/bridge/bridgeTypes';
import { lostItsWorker, withCrashRetry } from '@/features/generation/bridge/crashRetry';
import { buildLabelPlateColorConfig } from '@/features/bin-designer/utils/labelPlateColors';
import { decodeMeshData } from '@/shared/generation/meshAsset';
import type { MeshAsset, MeshAssetEntry } from '@/shared/generation/meshAsset';
import { parseSTLBinary } from '@/shared/generation/stlParser';
import { buildSTLBufferFromIndexed } from '@/features/generation/export/stlExporter';
import { packageFilesAsZip } from '@/shared/generation/zipExport';
import type { ZipBinaryFile, ZipTextFile } from '@/shared/generation/zipExport';
import type { ExportFileFormat, ExportFileNameConfig } from '@/shared/types/bin';
import type { SplitMode } from '@/shared/utils/splitPositions';
import type { PrintSettings } from '@/shared/printSettings';
import { buildBaseplateExportPieces } from '@/features/baseplate/utils/buildBaseplateExportPieces';
import type { BaseplateExportBridge } from '@/features/baseplate/utils/buildBaseplateExportPieces';
import { layoutBaseplateExportInput } from '@/features/baseplate/utils/layoutBaseplateExport';
import {
  buildMultiObject3MFObjects,
  buildSinglePiece3MFObject,
  buildSplit3MFObjects,
} from '@/features/bin-designer/utils/binDownloadHelpers';
import {
  buildLayoutProjectFile,
  createProjectPartCollector,
} from '@/shared/generation/buildProjectFile';
import { dedupeFileNames } from '@/shared/generation/dedupeFileNames';
import { buildThreeMFPrintSettings } from '@/shared/generation/stlTo3mf';
import { labelPlateExportOptions } from '@/shared/generation/labelPlateExportOptions';
import type { LabelPlateExportSpec } from '@/shared/generation/bridge';
import { planLayoutBinExport, positionsOf } from './planLayoutBinExport';
import type { LayoutExportable, LoadedDesign } from './planLayoutBinExport';
import { planLabelPlateExport } from './planLabelPlateExport';
import { buildLayoutManifest } from './buildLayoutManifest';
import type { ManifestLabelGroup, ManifestSkippedBins } from './buildLayoutManifest';
import { buildPrintList, projectObjectPrefix } from '@/shell/layoutExport/buildPrintList';
import { baseNameOf, combinedFiles, splitFiles } from './layoutExportFiles';

/** The exports that a layout export asks of a bridge. */
export type LayoutExportBridge = BaseplateExportBridge &
  Pick<
    GenerationBridge,
    'exportBin' | 'exportCombined' | 'exportItem' | 'exportLabelPlates' | 'exportSplitBin'
  >;

export type LayoutExportPhase = 'bins' | 'labels' | 'baseplate';

export interface AcceptedFaults {
  readonly designIds: readonly DesignId[];
  readonly labelPlates: boolean;
}

export interface LayoutExportRequest {
  readonly layout: Layout;
  /** Each linked design, or null for one that did not load. */
  readonly loaded: readonly LoadedDesign[];
  readonly printSettings: PrintSettings;
  readonly splitMode: SplitMode;
  /** How label plates share sheets. Default `mixed`. */
  readonly labelSheets?: LabelSheetMode;
  readonly extendLipColorAcrossSplits?: boolean;
  readonly format: ExportFileFormat;
  readonly zipBaseName: string;
  readonly fileNameConfig: ExportFileNameConfig;
  readonly stopAtFault?: boolean;
  readonly acceptedFaults?: AcceptedFaults;
  readonly bridge: LayoutExportBridge;
  readonly pool: WorkerPool | null;
  /** The mesh of an imported-mesh design, or null when its stored file is gone. */
  readonly resolveMeshAsset: (entry: MeshAssetEntry) => Promise<MeshAsset | null>;
  readonly onProgress?: (
    progress: { phase: LayoutExportPhase; current: number; total: number } | null
  ) => void;
}

/** A design whose bins crashed the engine twice or have a fault, with those bins. */
export interface FailedDesign extends ManifestSkippedBins {
  readonly designId: DesignId;
  readonly widthUnits: number;
  readonly depthUnits: number;
  readonly heightUnits: number;
}

interface LeftOut {
  readonly failedItems: number;
  readonly crashedDesigns: readonly FailedDesign[];
  /** One for each file that failed, in the order that they failed. */
  readonly errors: readonly unknown[];
}

export type LayoutExportResult =
  | {
      readonly kind: 'meshFault';
      readonly designs: readonly FailedDesign[];
      readonly labelPlates: boolean;
    }
  | ({ readonly kind: 'nothing'; readonly engineCrashed: boolean } & LeftOut)
  | ({ readonly kind: 'projectFailed'; readonly projectError: unknown } & LeftOut)
  | ({
      readonly kind: 'zip';
      readonly zip: Blob;
      readonly fileName: string;
      readonly fileCount: number;
      /** Bin, mesh and assembly parts in the archive. */
      readonly shippedParts: number;
      readonly labelsFailed: boolean;
      /** The bins that print without their floor text, because the floor has no room for it. */
      readonly floorTextOmitted: readonly string[];
      readonly baseplate: boolean;
      /** Why the baseplate is missing, when it failed. */
      readonly baseplateError: unknown;
    } & LeftOut);

function prefixedObjects<T extends { readonly name?: string }>(
  objects: readonly T[],
  binPath: string
): T[] {
  const prefix = projectObjectPrefix(binPath);
  return objects.map((o) => ({ ...o, name: `${prefix}${o.name ?? ''}` }));
}

/** By design, not by name: two designs can share one. */
function failedDesigns(failed: readonly LayoutExportable[]): FailedDesign[] {
  const byDesign = new Map<DesignId, LayoutExportable[]>();
  for (const e of failed) byDesign.set(e.designId, [...(byDesign.get(e.designId) ?? []), e]);
  return [...byDesign.values()].map((files) => {
    const [{ designId, designName, params }] = files;
    return {
      designId,
      designName,
      widthUnits: params.width,
      depthUnits: params.depth,
      heightUnits: params.height,
      positions: positionsOf(files.flatMap((e) => e.bins)),
    };
  });
}

export async function exportLayoutFiles(request: LayoutExportRequest): Promise<LayoutExportResult> {
  const { layout, loaded, printSettings, format, zipBaseName, fileNameConfig, pool, onProgress } =
    request;
  const bridge = withCrashRetry(request.bridge);
  const bins = layout.bins;

  // A whole-layout 3MF export is a slicer PROJECT: one file holding every
  // part, already packed onto build plates, instead of a pile of models
  // the user arranges by hand. Every phase below still produces plain
  // STL parts (`partFormat`); they are folded into the project file once
  // the file list is complete, so a new part type joins it for free.
  const projectMode = format === '3mf';
  const partFormat: ExportFileFormat = projectMode ? 'stl' : format;

  // Parts destined for the project file. A part joins this collector
  // INSTEAD of the archive, carrying whatever colorConfig its own builder
  // derived.
  const projectParts = createProjectPartCollector();

  // The dialog's custom name applies to the ZIP archive only; inner files
  // fall back to a descriptive style (a single custom name across many
  // files would just collide). Descriptive/compact pass straight through.
  const innerConfig: ExportFileNameConfig =
    fileNameConfig.style === 'custom'
      ? { style: 'descriptive', customName: '', format: partFormat }
      : fileNameConfig;
  const plan = planLayoutBinExport({
    bins,
    loaded: [...loaded],
    format: partFormat,
    fileNameConfig: innerConfig,
    printSettings,
    appSplitMode: request.splitMode,
    layout,
    printBed: {
      widthMm: layout.printBedSize,
      depthMm: layout.printBedDepth ?? layout.printBedSize,
    },
  });

  // Phase 1 — bins. The bridge emits STL/STEP only; 3MF + companion parts
  // are packaged here. Worker format: STEP stays STEP, STL and 3MF both
  // export STL geometry.
  const workerFormat: ExportFormat = partFormat === 'step' ? 'step' : 'stl';
  const binTotal = plan.exportable.length + plan.meshExportable.length + plan.itemExportable.length;
  const binProgress = (current: number): void =>
    onProgress?.({ phase: 'bins', current, total: binTotal });
  binProgress(0);

  const binFiles: ZipBinaryFile[] = [];
  // Three routes, in priority order: needing a cut wins over having
  // companions, since a split design gets its companions from a second
  // combined pass anyway. Of the bins that fit whole, body-only designs
  // export in parallel via the pool while designs with a lid or removable
  // dividers go through the (non-poolable) combined flow. Execution order
  // below is pool-first — the parallel batch should not wait behind the
  // sequential ones.
  const splits = plan.exportable.filter((e) => e.split !== null);
  const whole = plan.exportable.filter((e) => e.split === null);
  const simple = whole.filter((e) => e.companions.length === 0);
  const companions = whole.filter((e) => e.companions.length > 0);
  let done = 0;

  const errors: unknown[] = [];

  // A bin on which the engine crashed twice stays out of the archive. Any
  // other failure of a bin stops the export.
  const crashedFiles = new Set<LayoutExportable>();
  const exportUnlessCrashed = async <T>(
    e: LayoutExportable,
    run: () => Promise<T>
  ): Promise<T | null> => {
    try {
      return await run();
    } catch (error) {
      if (!lostItsWorker(error)) throw error;
      crashedFiles.add(e);
      errors.push(error);
      return null;
    } finally {
      done++;
    }
  };

  const noFloorText = new Set<LayoutExportable>();
  const faultyFiles = new Set<LayoutExportable>();
  const stopsAt = ({ data }: { readonly data: ZipBinaryFile['data'] }): boolean =>
    request.stopAtFault === true && workerFormat === 'stl' && hasMeshFault(data);
  const testMesh = (
    e: LayoutExportable,
    pieces: readonly { readonly data: ZipBinaryFile['data'] }[]
  ): void => {
    if (pieces.some(stopsAt)) faultyFiles.add(e);
  };
  const meshFault = (labelPlates: boolean): LayoutExportResult => ({
    kind: 'meshFault',
    designs: failedDesigns(plan.exportable.filter((e) => faultyFiles.has(e))),
    labelPlates,
  });

  const bodies = new Map<LayoutExportable, ExportResult>();
  const queue = [...simple];
  const exportBodies = async (worker: LayoutExportBridge): Promise<void> => {
    for (let e = queue.shift(); e; e = queue.shift()) {
      // Scale each socket bin's pocket to the live nozzle (transient — never
      // persisted). No-op for non-socket designs.
      const params = withSocketNozzle(e.params, printSettings.nozzleSizeMm);
      try {
        const body = await exportUnlessCrashed(e, () => worker.exportBin(params, workerFormat));
        if (body) {
          bodies.set(e, body);
          if (body.floorTextOmitted) noFloorText.add(e);
          testMesh(e, [body]);
        }
      } catch (error) {
        // The export is lost, so the other workers take no more bins.
        queue.length = 0;
        throw error;
      }
      binProgress(done);
    }
  };
  if (simple.length > 0 && pool && !pool.isDestroyed && pool.size > 1) {
    await pool.onEachWorker((worker) => exportBodies(withCrashRetry(worker)));
  } else {
    await exportBodies(bridge);
  }
  for (const e of simple) {
    const body = bodies.get(e);
    if (!body) continue;
    if (projectMode) {
      projectParts.addObjects([
        buildSinglePiece3MFObject(body.data, body.faceGroups, e.params, baseNameOf(e.path), true),
      ]);
    } else {
      binFiles.push({ path: e.path, data: body.data });
    }
  }

  for (const e of companions) {
    const nozzle = printSettings.nozzleSizeMm;
    const fit = wholeBinPartsBedFit(e.params, nozzle, layout.printBedSize, layout.printBedDepth);
    const exportParams = withSocketNozzle(e.params, nozzle);
    const result = await exportUnlessCrashed(e, () =>
      bridge.exportCombined(exportParams, workerFormat, { bedFit: fit })
    );
    binProgress(done);
    if (!result) continue;
    if (result.floorTextOmitted) noFloorText.add(e);
    testMesh(e, result.pieces);
    if (projectMode) {
      // Each companion is its own print, so they enter the packer as
      // independent parts rather than as one pre-arranged assembly.
      projectParts.addObjects(
        prefixedObjects(
          buildMultiObject3MFObjects(
            result.pieces,
            result.faceGroups,
            e.params,
            result.lidFaceGroups
          ),
          e.path
        )
      );
    } else {
      binFiles.push(...(await combinedFiles(result, partFormat, e.path, e.params)));
    }
  }

  // Oversized bins — cut into bed-sized pieces the same way the bin
  // designer's split export does, so the ZIP ships something printable
  // instead of one part that doesn't fit the machine.
  for (const e of splits) {
    const { split } = e;
    if (!split) continue;
    const result = await exportUnlessCrashed(e, () =>
      splitFiles(bridge, e, split, partFormat, printSettings, workerFormat)
    );
    binProgress(done);
    if (!result) continue;
    const { files, parts } = result;
    if (parts.floorTextOmitted) noFloorText.add(e);
    testMesh(e, files);
    if (projectMode) {
      projectParts.addObjects(
        prefixedObjects(
          buildSplit3MFObjects(parts, e.params, {
            extendLipColorAcrossCuts: request.extendLipColorAcrossSplits === true,
          }),
          e.path
        )
      );
    } else {
      binFiles.push(...files);
    }
  }

  // Failed per-design exports (corrupt mesh asset, worker item failure)
  // degrade to a partial archive; their paths drop out of the manifest,
  // totals, and outcome decisions below.
  const failedItemPaths = new Set<string>();
  let itemCrashed = false;

  // Phase 1.5 — imported-mesh designs: the stored asset IS the geometry,
  // decoded and re-serialized here on the main thread (no worker slot
  // needed). Plan already excludes these under STEP. A single corrupt
  // asset skips that design rather than aborting the whole archive.
  for (const m of plan.meshExportable) {
    const asset = await request.resolveMeshAsset(m.asset);
    const decoded = asset ? await decodeMeshData(asset.data, asset.triangleCount) : null;
    if (decoded && isOk(decoded)) {
      const stl = buildSTLBufferFromIndexed(
        decoded.value.positions,
        new Float32Array(0),
        decoded.value.indices,
        baseNameOf(m.path)
      );
      if (projectMode) projectParts.addStl(baseNameOf(m.path), stl);
      else binFiles.push({ path: m.path, data: stl });
    } else {
      failedItemPaths.add(m.path);
      const damage = decoded?.error;
      const why = damage && 'errors' in damage ? damage.errors.join(' ') : damage?.message;
      errors.push(new Error(why ?? 'The stored mesh is missing'));
    }
    done++;
    binProgress(done);
  }

  // Phase 1.6 — Workshop assemblies: generated in the worker via the
  // item export path (STEP carries exact BREP, so no format skip).
  for (const a of plan.itemExportable) {
    try {
      const result = await bridge.exportItem(a.item, workerFormat);
      if (projectMode) projectParts.addStl(baseNameOf(a.path), result.data);
      else binFiles.push({ path: a.path, data: result.data });
    } catch (error) {
      itemCrashed ||= lostItsWorker(error);
      failedItemPaths.add(a.path);
      errors.push(error);
    }
    done++;
    binProgress(done);
  }

  // Estimates for parts that failed above must not survive into the
  // manifest totals or the 3MF print settings.
  const crashed = plan.exportable.filter((e) => crashedFiles.has(e));
  const failedPaths = new Set([...failedItemPaths, ...crashed.map((e) => e.path)]);
  const leftOut: LeftOut = {
    failedItems: failedItemPaths.size,
    crashedDesigns: failedDesigns(crashed),
    errors,
  };
  const adjustedTotals = plan.manifestBins
    .filter((b) => failedPaths.has(b.path))
    .reduce(
      (acc, b) => ({
        filamentGrams: acc.filamentGrams - b.filamentGrams * b.quantity,
        printTimeMinutes: acc.printTimeMinutes - b.printTimeMinutes * b.quantity,
      }),
      { ...plan.totals }
    );

  // Phase 1.7 — swappable label plates for socket-mode designs:
  // bed-sized sheets in labels/. A plate failure must not
  // lose a good bin export, so it degrades to an archive without labels.
  // A knife rest ships with its block, so it is left out with it too.
  const leftOutIds = expandPairIds(
    new Set([...plan.unbuildableBins, ...crashed.flatMap((e) => e.bins)].map((bin) => bin.id)),
    layout.bins
  );
  const platePlan = planLabelPlateExport(
    { ...layout, bins: layout.bins.filter((bin) => !leftOutIds.has(bin.id)) },
    loaded,
    printSettings.nozzleSizeMm,
    { sheets: request.labelSheets ?? 'mixed', withColors: projectMode }
  );
  const labelFiles: ZipBinaryFile[] = [];
  const labelParts = createProjectPartCollector();
  const manifestLabels: ManifestLabelGroup[] = [];
  let labelsFailed = false;
  let faultyPlates = false;
  if (platePlan.groups.length > 0) {
    try {
      const sheetNames = dedupeFileNames(
        platePlan.groups.flatMap((g) => g.sheetNames.map((name) => `${name}.${partFormat}`))
      );
      let nameIndex = 0;
      let sheetsDone = 0;
      const sheetTotal = platePlan.groups.reduce((sum, g) => sum + g.sheets.length, 0);
      if (sheetTotal > 0) onProgress?.({ phase: 'labels', current: 0, total: sheetTotal });
      for (const group of platePlan.groups) {
        const options = labelPlateExportOptions(
          group.textDefaults,
          printSettings.layerHeightMm,
          group.textSizeCaptions
        );
        const sheetPaths: string[] = [];
        for (const sheet of group.sheets) {
          const path = `labels/${sheetNames[nameIndex++]}`;
          const specs: LabelPlateExportSpec[] = sheet.map((p) => ({
            widthU: p.widthU,
            text: p.text,
            icon: p.icon,
            position: p.position,
            textSizeGroup: p.textSizeGroup,
          }));
          const result = await bridge.exportLabelPlates(specs, options, workerFormat);
          if (stopsAt(result)) {
            if (request.acceptedFaults?.labelPlates !== true) return meshFault(true);
            faultyPlates = true;
          }
          if (projectMode) {
            const parsed = parseSTLBinary(result.data);
            labelParts.addStl(
              baseNameOf(path),
              result.data,
              isOk(parsed)
                ? buildLabelPlateColorConfig(
                    result.faceGroups,
                    parsed.value.vertices.length / 9,
                    group.featureColors
                  )
                : undefined
            );
          } else {
            labelFiles.push({ path, data: result.data });
          }
          sheetPaths.push(path);
          sheetsDone++;
          onProgress?.({ phase: 'labels', current: sheetsDone, total: sheetTotal });
        }
        manifestLabels.push({
          sheetPaths,
          designs: group.designs.map((d) => ({
            designName: d.designName,
            plates: d.manifestPlates,
            oversizedCount: d.oversizedCount,
          })),
        });
      }
      projectParts.addObjects(labelParts.parts);
    } catch (error) {
      labelsFailed = true;
      errors.push(error);
      labelFiles.length = 0;
      manifestLabels.length = 0;
    }
  }
  const acceptedDesigns = new Set(request.acceptedFaults?.designIds);
  if ([...faultyFiles].some((e) => !acceptedDesigns.has(e.designId))) {
    return meshFault(faultyPlates);
  }

  // Phase 2 — baseplate. A baseplate failure (e.g. a degenerate drawer)
  // must not lose a good bin export, so it degrades to a bins-only archive.
  let baseplateError: unknown = null;
  const bp = await buildBaseplateExportPieces(
    bridge,
    pool,
    layoutBaseplateExportInput(layout, {
      format: partFormat,
      fileNameConfig: innerConfig,
      printSettings: {
        nozzleSizeMm: printSettings.nozzleSizeMm,
        layerHeightMm: printSettings.layerHeightMm,
        infillPercent: printSettings.infillPercent,
        maxPrintHeightMm: printSettings.maxPrintHeightMm,
      },
      onProgress: (p) => onProgress?.(p ? { phase: 'baseplate', ...p } : null),
    })
  ).catch((error: unknown) => {
    // Keep the reason: an over-bed custom split is a fixable user mistake,
    // and the generic bins-only notice would not say which pieces or why.
    baseplateError = error;
    errors.push(error);
    return null;
  });

  // Nothing usable — don't ship an empty archive. Meshes and assemblies
  // count: a layout of only those still has bin files worth shipping,
  // minus any exports that failed above.
  const shippedParts = binTotal - failedPaths.size;
  if (shippedParts === 0 && !bp) {
    const engineCrashed = crashed.length > 0 || itemCrashed || lostItsWorker(baseplateError);
    return { kind: 'nothing', engineCrashed, ...leftOut };
  }

  const baseplateParts = bp
    ? bp.pieces.map((p) => ({
        path: `baseplate/${p.label ? `${bp.baseNameNoExt}_${p.label}` : bp.baseNameNoExt}${bp.extension}`,
        data: p.data,
        copies: p.copies,
      }))
    : null;

  // Assemble the archive.
  const binaryFiles: ZipBinaryFile[] = [
    ...binFiles,
    ...labelFiles,
    ...(baseplateParts ?? []).map((p) => ({ path: p.path, data: p.data })),
    ...(bp?.assemblyImage ? [{ path: 'baseplate/assembly-map.png', data: bp.assemblyImage }] : []),
  ];

  let projectPlateCount = 0;
  let projectPartCount = 0;
  let projectOversize: readonly string[] = [];
  if (projectMode) {
    if (bp) {
      for (const piece of bp.pieces) {
        projectParts.addStl(
          piece.label ? `${bp.baseNameNoExt}_${piece.label}` : bp.baseNameNoExt,
          piece.data
        );
      }
    }
    try {
      const project = await buildLayoutProjectFile(projectParts.parts, {
        name: zipBaseName,
        bedWidthMm: layout.printBedSize,
        bedDepthMm: layout.printBedDepth ?? layout.printBedSize,
        printSettings: buildThreeMFPrintSettings(printSettings, {
          printTimeMinutes: adjustedTotals.printTimeMinutes,
          gramsFilament: adjustedTotals.filamentGrams,
        }),
      });
      if (project) {
        binaryFiles.length = 0;
        binaryFiles.push(
          { path: `${zipBaseName}.3mf`, data: project.data },
          ...(bp?.assemblyImage
            ? [{ path: 'baseplate/assembly-map.png', data: bp.assemblyImage }]
            : [])
        );
        projectPlateCount = project.plateCount;
        projectPartCount = project.partCount;
        projectOversize = project.oversizeNames;
      }
    } catch (error) {
      errors.push(error);
      return { kind: 'projectFailed', projectError: error, ...leftOut };
    }
  }

  const withoutFloorText = plan.exportable.filter((e) => noFloorText.has(e));
  const shippedBins = plan.manifestBins
    .filter((b) => !failedPaths.has(b.path))
    .map((b) =>
      withoutFloorText.some((e) => e.path === b.path)
        ? { ...b, floorTextOmitted: true as const }
        : b
    );
  const manifest = buildLayoutManifest({
    layoutName: layout.name,
    format,
    bins: shippedBins,
    baseplate: bp
      ? {
          pieceCount: bp.pieces.length,
          guidePath: bp.guideText ? 'baseplate/print-guide.txt' : undefined,
          imagePath: bp.assemblyImage ? 'baseplate/assembly-map.png' : undefined,
        }
      : null,
    labels: manifestLabels.length > 0 ? manifestLabels : null,
    project:
      projectPlateCount > 0
        ? {
            fileName: `${zipBaseName}.3mf`,
            plateCount: projectPlateCount,
            partCount: projectPartCount,
            oversizeNames: projectOversize,
          }
        : null,
    skipped: { ...plan.skipped, crashedDesigns: leftOut.crashedDesigns },
    totals: adjustedTotals,
  });

  const printList = buildPrintList({
    layoutName: layout.name,
    bins: shippedBins,
    labelSheetPaths: manifestLabels.flatMap((group) => group.sheetPaths),
    baseplateParts,
    projectFileName: projectPlateCount > 0 ? `${zipBaseName}.3mf` : null,
  });

  const textFiles: ZipTextFile[] = [
    { name: 'manifest.txt', content: manifest },
    { name: 'print-list.txt', content: printList },
  ];
  if (bp?.guideText) {
    textFiles.push({ name: 'baseplate/print-guide.txt', content: bp.guideText });
  }

  return {
    kind: 'zip',
    zip: packageFilesAsZip(binaryFiles, textFiles),
    fileName: `${zipBaseName}.zip`,
    fileCount: binaryFiles.length,
    shippedParts,
    ...leftOut,
    labelsFailed,
    floorTextOmitted: [
      ...new Set(
        withoutFloorText.map((e) => floorTextBinName(e.params, e.bins[0].label, e.designName))
      ),
    ],
    baseplate: bp !== null,
    baseplateError,
  };
}
