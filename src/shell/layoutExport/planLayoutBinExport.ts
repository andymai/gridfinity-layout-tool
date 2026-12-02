/**
 * Pure planning step for the bin half of a whole-layout export.
 *
 * Given the layout's bins and the resolved (loaded) linked designs, it decides
 * which designs are exportable, dedupes their file names, computes per-design
 * quantities + estimates, and buckets everything that gets skipped. Kept pure
 * (no bridge, no IndexedDB) so the orchestration hook stays a thin shell.
 */

import type {
  Bin,
  DesignId,
  Drawer,
  MagnetAnchor,
  OverhangConfig,
  StoredBaseplateParams,
} from '@/core/types';
import type { SavedDesign, BinParams } from '@/features/bin-designer';
import { generateFileName } from '@/features/bin-designer';
// Deep import (not the barrel): the bin-designer barrel is eagerly loaded by App,
// and this code only runs inside the lazy layout-export chunk.
import { shouldGenerateLid } from '@/features/bin-designer/utils/lidCompatibility';
import { sanitizeFileName } from '@/features/bin-designer/utils/fileNaming';
import { hasDetachableFeet } from '@/shared/types/bin';
import { shouldGenerateKnifeRest } from '@/shared/utils/knifeRestPlan';
import { getSplitPieceCount, getSplitPlanePositionsMm } from '@/shared/utils/splitPositions';
import { binBedFit, type BinBedFit } from '@/shared/utils/binSplitFit';
import { splitHasConnectors } from '@/shared/generation/splitUtils';
import { withLowProfileBase } from '@/shared/generation/lowProfileBase';
import { resolveBinOverhang } from '@/shared/utils/drawerMargin';
import { overhangKey as resolvedOverhangKey, resolveOverhang } from '@/shared/utils/overhang';
import type { ExportFileFormat, ExportFileNameConfig } from '@/shared/types/bin';
import type { MeshAssetEntry } from '@/shared/generation/meshAsset';
import { hasMeshImprints } from '@/shared/generation/meshAsset';
import { importedMeshDescriptor } from '@/shared/items/importedMesh/descriptor';
import { assemblyDescriptor } from '@/shared/items/assembly/descriptor';
import type { GridfinityItem, ImportedMeshStructure, ItemEnvelope } from '@/shared/types/item';
import type { AssemblyStructure } from '@/shared/types/assembly';
import { assemblyHeightUnits } from '@/shared/types/assemblyPlacement';
import { GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';
import type { PrintSettings } from '@/shared/printSettings';
import {
  estimateMeshFilament,
  estimateStandardBinFilament,
} from '@/shared/printSettings/standardBinVolume';
import { dedupeFileNames } from './dedupeFileNames';
import type { ManifestBinEntry, ManifestSkipped } from './buildLayoutManifest';
import { normalizeSlant, planSlantSupport } from '@/shared/utils/slantPlan';
import { overhangInDesign, placedSideInDesign } from '@/shared/utils/placementTurn';
import { placementCaption, withPlacedTabCaption } from '@/shared/utils/placedCaption';

/** A linked design id resolved against storage; `design` is null when it failed to load. */
export interface LoadedDesign {
  readonly id: DesignId;
  readonly design: SavedDesign | null;
}

/** Cut planes for a bin too large to print in one piece. */
export interface LayoutSplitPlan {
  readonly cutPlanesX: number[];
  readonly cutPlanesY: number[];
  readonly totalPieceCount: number;
  /** The bed the bin is split for, so a removable divider is cut to fit too. */
  readonly printBed: PrintBedSize;
}

export interface LayoutExportable {
  readonly params: BinParams;
  /** ZIP path for the design's main body, e.g. `bins/box_1x1x6.stl`. */
  readonly path: string;
  /**
   * Companion parts the design ships (`lid`, `dividers`). When non-empty the
   * design is exported via the combined flow so those parts are included.
   */
  readonly companions: readonly string[];
  /**
   * Set when the bin exceeds the print bed and has to ship as several pieces
   *. Null for a bin that fits, and always null under STEP — that format
   * carries exact BREP for downstream CAD, which the split path can't produce
   * (the bin designer refuses split STEP for the same reason).
   */
  readonly split: LayoutSplitPlan | null;
}

/** An imported-mesh design to export: the stored asset IS the geometry —
 *  decoded and re-serialized on the main thread, no worker round-trip. */
export interface LayoutMeshExportable {
  readonly asset: MeshAssetEntry;
  /** ZIP path, e.g. `bins/widget_bin.stl`. */
  readonly path: string;
  readonly quantity: number;
  readonly designName: string;
}

/** A Workshop assembly to export: generated in the worker via the item
 *  export path (envelope + structure), one file per design. */
export interface LayoutItemExportable {
  readonly item: GridfinityItem;
  /** ZIP path in the chosen format, e.g. `bins/workshop_2x2.stl` or `.step`. */
  readonly path: string;
  readonly quantity: number;
  readonly designName: string;
}

/** The layout's print bed, used to decide which bins have to be split. */
export interface PrintBedSize {
  readonly widthMm: number;
  readonly depthMm: number;
}

export interface LayoutBinExportPlan {
  readonly exportable: readonly LayoutExportable[];
  readonly meshExportable: readonly LayoutMeshExportable[];
  readonly itemExportable: readonly LayoutItemExportable[];
  readonly manifestBins: ManifestBinEntry[];
  readonly skipped: ManifestSkipped;
  readonly totals: { readonly filamentGrams: number; readonly printTimeMinutes: number };
}

/**
 * Cut planes for `params` against the layout's print bed, or null when the bin
 * prints whole. Mirrors the bin designer's `downloadSplit` so a bin exported
 * from the layout ZIP arrives in the same pieces it would from the designer.
 *
 * `fit` is `binBedFit` against that bed, shared with the designer: it charges
 * the bin's overhang, which layout bins routinely carry (`resolveBinOverhang`
 * grows them into the drawer margin), and reads the design's split switch.
 */
function binSplitPlan(
  params: BinParams,
  fit: BinBedFit,
  printBed: PrintBedSize
): LayoutSplitPlan | null {
  const gridUnitMmY = params.gridUnitMmY ?? params.gridUnitMm;
  const maxGrid = fit.chunk;
  if (params.width <= maxGrid.width && params.depth <= maxGrid.depth) return null;
  return {
    cutPlanesX: getSplitPlanePositionsMm(params.width, maxGrid.width, params.gridUnitMm),
    cutPlanesY: getSplitPlanePositionsMm(params.depth, maxGrid.depth, gridUnitMmY),
    totalPieceCount: getSplitPieceCount(params.width, params.depth, maxGrid.width, maxGrid.depth),
    printBed,
  };
}

/** Printable companion parts (lid, dividers, feet, handle rest) a bin design ships beyond its body. */
function binCompanions(params: BinParams): string[] {
  const companions: string[] = [];
  if (shouldGenerateLid(params)) companions.push('lid');
  // The simple path exports one body through `exportBin`, so a bin listing no
  // companion here ships without its feet.
  if (hasDetachableFeet(params.base)) companions.push('feet');
  // Same for a knife block's handle rest: a second solid the body-only path
  // cannot produce.
  if (shouldGenerateKnifeRest(params)) companions.push('knife-rest');
  if (planSlantSupport(params)) companions.push('slant-support');
  // Whether the tray exists needs the worker's dimensions, so a design that
  // asks for one takes the combined export, which leaves it out if not.
  if (params.slide.enabled) companions.push('slide-tray');
  if (params.style === 'slotted' && (params.slotConfig.x.enabled || params.slotConfig.y.enabled)) {
    companions.push('dividers');
  }
  return companions;
}

/**
 * The companions a split export still writes at full size. The lid and the
 * dividers are cut for the bed, and the feet are smaller than any bed.
 */
function wholeCompanions(companions: readonly string[]): string[] {
  return companions.filter((c) => c === 'slide-tray' || c === 'knife-rest');
}

function placedSlantKey(slant: Bin['slant']): string {
  return slant ? `${slant.angleDeg}:${slant.side}:${slant.endSupport === true ? 's' : ''}` : '';
}

/** Stable identity for a resolved overhang so bins with identical extension
 *  dedupe together; `'0'` for a non-extended bin. */
function overhangKey(overhang: OverhangConfig | null): string {
  return resolvedOverhangKey(resolveOverhang(overhang ?? undefined));
}

/** Grid coordinate as a filename-safe token: `2.5` → `2p5` (a literal dot would
 *  read as a file extension). */
function posToken(value: number): string {
  return String(value).replace('.', 'p');
}

/**
 * Mark an extended variant with the grid position it was generated for.
 *
 * Several bins sharing one design can resolve to different overhangs — three
 * equal columns across a span that isn't a whole number of grid units produce
 * three distinct meshes. Naming them from position makes each file traceable to
 * a spot in the layout; the alternative (`dedupeFileNames` appending `-2`, `-3`)
 * distinguishes them only by the order the planner happened to encounter them,
 * which tells the user nothing about which one to print where.
 *
 * `_pos` rather than bare coordinates because generated names already carry a
 * `WxDxH` token, so an `x`-prefixed suffix would read as another dimension.
 */
function withPositionSuffix(name: string, x: number, y: number): string {
  return withNameSuffix(name, `_pos${posToken(x)}-${posToken(y)}`);
}

/**
 * Name a variant after the layout label it prints, which is how the user tells
 * the files apart. Companion parts are written as `<body>_<part>` and only body
 * names are deduped, so the label sits in parentheses: no `_<part>` suffix can
 * end in one, which keeps a bin labelled "lid" off the plain variant's lid file
 * and "Screws_lid" off the "Screws" variant's.
 */
function withCaptionSuffix(name: string, caption: string): string {
  return withNameSuffix(name, ` (${sanitizeFileName(caption).replace(/[()]/g, '')})`);
}

function withNameSuffix(name: string, suffix: string): string {
  const dot = name.lastIndexOf('.');
  const base = dot === -1 ? name : name.slice(0, dot);
  const ext = dot === -1 ? '' : name.slice(dot);
  return `${base}${suffix}${ext}`;
}

interface BinExportGroup {
  readonly design: SavedDesign;
  readonly params: BinParams;
  readonly extended: boolean;
  /** The layout label printed in the design's blank caption; null when it prints its own. */
  readonly caption: string | null;
  quantity: number;
  /**
   * Every grid position this group's mesh is placed at. A group is keyed by
   * (design, resolved overhang), so identical extended bins share one file and
   * one file legitimately serves several positions. Sorted so the first entry is
   * a deterministic naming anchor regardless of bin iteration order.
   */
  positions: { x: number; y: number }[];
}

export interface LayoutBinExportInput {
  readonly bins: Bin[];
  readonly loaded: readonly LoadedDesign[];
  readonly format: ExportFileFormat;
  readonly fileNameConfig: ExportFileNameConfig;
  readonly printSettings: PrintSettings;
  readonly drawer: Pick<Drawer, 'width' | 'depth'>;
  readonly baseplate: StoredBaseplateParams | undefined;
  /** Decides which bins have to ship as several pieces. */
  readonly printBed: PrintBedSize;
  readonly magnetAnchor?: MagnetAnchor;
  readonly lowProfileBase?: boolean;
}

export function planLayoutBinExport(input: LayoutBinExportInput): LayoutBinExportPlan {
  const {
    bins,
    loaded,
    format,
    fileNameConfig,
    printSettings,
    drawer,
    baseplate,
    printBed,
    magnetAnchor,
    lowProfileBase,
  } = input;
  const unlinkedBins = bins.filter((b) => b.linkedDesignId === undefined).length;

  // Design-level skip tally + lookups of usable designs. Imported-mesh
  // designs export their stored asset directly; other paramsless kinds
  // (tool racks) stay in the skipped bucket.
  let nonBinDesigns = 0;
  let missingDesigns = 0;
  const designById = new Map<DesignId, SavedDesign>();
  const meshDesignById = new Map<
    DesignId,
    { design: SavedDesign; envelope: ItemEnvelope; structure: ImportedMeshStructure }
  >();
  const assemblyDesignById = new Map<
    DesignId,
    { design: SavedDesign; envelope: ItemEnvelope; structure: AssemblyStructure }
  >();
  for (const { id, design } of loaded) {
    if (!design) {
      missingDesigns++;
      continue;
    }
    if (!design.params) {
      if (design.structure?.kind === 'importedMesh' && design.envelope) {
        meshDesignById.set(id, {
          design,
          envelope: design.envelope,
          structure: design.structure,
        });
      } else if (design.structure?.kind === 'assembly' && design.envelope) {
        assemblyDesignById.set(id, {
          design,
          envelope: design.envelope,
          structure: design.structure,
        });
      } else {
        nonBinDesigns++;
      }
      continue;
    }
    designById.set(id, design);
  }

  // Group linked bins by (design, resolved overhang, placed slant, placed
  // caption). A bin that carries an explicit overhang or extends into the
  // drawer margin forms its own group; identical bins (extended or not) still
  // share one mesh. The overhang REPLACES the design's own overhang for that
  // instance.
  const groups = new Map<string, BinExportGroup>();
  const usable: BinExportGroup[] = [];
  // Designs a STEP export cannot represent because their pocket is carved out
  // of the tessellated mesh, not the solid. Skipped like imported meshes rather
  // than exported wrong — and,, rather than thrown on, which took
  // the entire ZIP down over one bin.
  const imprintStepSkipped = new Set<DesignId>();
  for (const b of bins) {
    if (b.linkedDesignId === undefined) continue;
    // The rest half of a knife-block pair is not its own part: the block's
    // combined export already emits the 'knife-rest' companion piece, so
    // planning the rest bin too would ship the whole design twice.
    if (b.pairRole === 'rest') continue;
    const design = designById.get(b.linkedDesignId);
    if (!design?.params) continue; // missing/non-bin already tallied above
    if (format === 'step' && hasMeshImprints(design.params)) {
      imprintStepSkipped.add(b.linkedDesignId);
      continue;
    }
    const drawerOverhang = resolveBinOverhang(b, drawer, baseplate);
    const overhang = drawerOverhang && overhangInDesign(drawerOverhang, b);
    // Inject the layout's magnet anchor and foot profile (source of truth),
    // overriding any value saved on the design, so exported bins mate with the
    // baseplate.
    const layoutParams = withLowProfileBase(design.params, lowProfileBase);
    const fitted: BinParams = overhang
      ? { ...layoutParams, overhang, magnetAnchor }
      : { ...layoutParams, magnetAnchor };
    // A placed slant replaces the design's own, so the last bin of a row can
    // carry the end support its design does not; then the lip goes, as it
    // does for any slanted design. It faces the drawer, so a design that
    // stands turned prints it turned back.
    const placed = b.slant
      ? { ...b.slant, side: placedSideInDesign(b.slant.side, b, design.params) }
      : b.slant;
    const slanted = normalizeSlant(placed ? { ...fitted, slant: placed } : fitted);
    const params = withPlacedTabCaption(slanted, b.label);
    // Keyed only when the label reaches the mesh, so every other design still
    // ships one file for all its bins.
    const caption = params === slanted ? null : placementCaption(b.label);
    const key = `${b.linkedDesignId}|${overhangKey(overhang)}|${placedSlantKey(placed)}${
      caption === null ? '' : `|${caption}`
    }`;
    const existing = groups.get(key);
    if (existing) {
      existing.quantity++;
      existing.positions.push({ x: b.x, y: b.y });
      continue;
    }
    const group: BinExportGroup = {
      design,
      params,
      extended: overhang !== null,
      caption,
      quantity: 1,
      positions: [{ x: b.x, y: b.y }],
    };
    groups.set(key, group);
    usable.push(group);
  }

  // Sort so the naming anchor (and the manifest listing) don't depend on the
  // order bins happen to appear in the layout.
  for (const g of groups.values()) {
    g.positions.sort((a, b) => a.x - b.x || a.y - b.y);
  }

  // Group linked bins on imported-mesh designs by design id (no overhang or
  // margin variants — a stored mesh is not extendable). STEP cannot carry a
  // mesh (no BREP solid), so under STEP these become a skip tally instead.
  interface MeshExportGroup {
    readonly design: SavedDesign;
    readonly envelope: ItemEnvelope;
    readonly structure: ImportedMeshStructure;
    quantity: number;
  }
  const meshGroups = new Map<DesignId, MeshExportGroup>();
  for (const b of bins) {
    if (b.linkedDesignId === undefined) continue;
    const mesh = meshDesignById.get(b.linkedDesignId);
    if (!mesh) continue;
    const existing = meshGroups.get(b.linkedDesignId);
    if (existing) {
      existing.quantity++;
    } else {
      meshGroups.set(b.linkedDesignId, { ...mesh, quantity: 1 });
    }
  }
  const meshUsable = format === 'step' ? [] : [...meshGroups.values()];
  const meshDesignsStepSkipped = format === 'step' ? meshGroups.size : 0;

  // Group linked bins on assembly designs by design id. Unlike meshes these
  // export fine under STEP — the worker item path carries exact BREP.
  interface AssemblyExportGroup {
    readonly design: SavedDesign;
    readonly envelope: ItemEnvelope;
    readonly structure: AssemblyStructure;
    quantity: number;
  }
  const assemblyGroups = new Map<DesignId, AssemblyExportGroup>();
  for (const b of bins) {
    if (b.linkedDesignId === undefined) continue;
    const assembly = assemblyDesignById.get(b.linkedDesignId);
    if (!assembly) continue;
    const existing = assemblyGroups.get(b.linkedDesignId);
    if (existing) {
      existing.quantity++;
    } else {
      assemblyGroups.set(b.linkedDesignId, { ...assembly, quantity: 1 });
    }
  }
  const assemblyUsable = [...assemblyGroups.values()];

  // One dedupe pass across bin AND mesh names so an imported design can't
  // silently collide with a parametric design of the same stem.
  const fileNames = dedupeFileNames([
    ...usable.map((u) => {
      const generated = generateFileName(
        u.params,
        format,
        u.design.exportFileNameConfig ?? fileNameConfig,
        u.design.name
      );
      const name = u.caption === null ? generated : withCaptionSuffix(generated, u.caption);
      return u.extended ? withPositionSuffix(name, u.positions[0].x, u.positions[0].y) : name;
    }),
    ...meshUsable.map(
      (m) => `${importedMeshDescriptor.exportFileName(m.envelope, m.structure)}.${format}`
    ),
    ...assemblyUsable.map(
      (a) => `${assemblyDescriptor.exportFileName(a.envelope, a.structure)}.${format}`
    ),
  ]);
  const meshFileNames = fileNames.slice(usable.length, usable.length + meshUsable.length);
  const itemFileNames = fileNames.slice(usable.length + meshUsable.length);

  const paths = fileNames.slice(0, usable.length).map((name) => `bins/${name}`);
  const meshPaths = meshFileNames.map((name) => `bins/${name}`);
  const itemPaths = itemFileNames.map((name) => `bins/${name}`);
  const companions = usable.map((u) => binCompanions(u.params));
  const bedFits = usable.map((u) => binBedFit(u.params, printBed.widthMm, printBed.depthMm));
  const exportable = usable.map((u, i) => ({
    params: u.params,
    path: paths[i],
    companions: companions[i],
    split: binSplitPlan(u.params, bedFits[i], printBed),
  }));

  let totalGrams = 0;
  let totalMinutes = 0;
  const manifestBins: ManifestBinEntry[] = usable.map((u, i) => {
    const est = estimateStandardBinFilament(
      u.params.width,
      u.params.depth,
      u.params.height,
      printSettings,
      u.params.gridUnitMm,
      u.params.heightUnitMm,
      u.params.gridUnitMmY,
      u.params.base.lowProfile === true
    );
    totalGrams += est.gramsFilament * u.quantity;
    totalMinutes += est.printTimeMinutes * u.quantity;
    const split = exportable[i].split;
    return {
      path: paths[i],
      designName: u.design.name,
      widthUnits: u.params.width,
      depthUnits: u.params.depth,
      heightUnits: u.params.height,
      quantity: u.quantity,
      filamentGrams: est.gramsFilament,
      printTimeMinutes: est.printTimeMinutes,
      companions: companions[i],
      ...(split
        ? {
            splitPieces: split.totalPieceCount,
            splitConnectors: splitHasConnectors(u.params),
            ...(wholeCompanions(companions[i]).length > 0
              ? { oversizedCompanions: wholeCompanions(companions[i]) }
              : {}),
          }
        : {}),
      ...(bedFits[i].keptWhole ? { keptWhole: true } : {}),
      ...(u.extended ? { atPositions: u.positions } : {}),
    };
  });

  const meshExportable: LayoutMeshExportable[] = meshUsable.map((m, i) => ({
    asset: m.structure.asset,
    path: meshPaths[i],
    quantity: m.quantity,
    designName: m.design.name,
  }));

  for (let i = 0; i < meshUsable.length; i++) {
    const m = meshUsable[i];
    // Measured solid volume beats the standard-bin wall model when present
    // (pre-volume imports fall back to the analytical estimate).
    const est = m.structure.volumeMm3
      ? estimateMeshFilament(m.structure.volumeMm3, printSettings)
      : estimateStandardBinFilament(
          m.envelope.width,
          m.envelope.depth,
          m.structure.heightUnits,
          printSettings,
          m.envelope.gridUnitMm,
          m.envelope.heightUnitMm
        );
    totalGrams += est.gramsFilament * m.quantity;
    totalMinutes += est.printTimeMinutes * m.quantity;
    manifestBins.push({
      path: meshPaths[i],
      designName: m.design.name,
      widthUnits: m.envelope.width,
      depthUnits: m.envelope.depth,
      heightUnits: m.structure.heightUnits,
      quantity: m.quantity,
      filamentGrams: est.gramsFilament,
      printTimeMinutes: est.printTimeMinutes,
    });
  }

  const itemExportable: LayoutItemExportable[] = assemblyUsable.map((a, i) => ({
    item: { envelope: a.envelope, structure: a.structure },
    path: itemPaths[i],
    quantity: a.quantity,
    designName: a.design.name,
  }));

  for (let i = 0; i < assemblyUsable.length; i++) {
    const a = assemblyUsable[i];
    const heightUnits = assemblyHeightUnits(
      a.structure,
      a.envelope.heightUnitMm,
      GRIDFINITY_SPEC.SOCKET_HEIGHT + a.structure.base.floorThickness,
      { w: a.envelope.width * a.envelope.gridUnitMm, d: a.envelope.depth * a.envelope.gridUnitMm }
    );
    // The wall-model estimate over-reads an open holder, but it is the same
    // fallback pre-volume meshes use, and the manifest labels it an estimate.
    const est = estimateStandardBinFilament(
      a.envelope.width,
      a.envelope.depth,
      heightUnits,
      printSettings,
      a.envelope.gridUnitMm,
      a.envelope.heightUnitMm
    );
    totalGrams += est.gramsFilament * a.quantity;
    totalMinutes += est.printTimeMinutes * a.quantity;
    manifestBins.push({
      path: itemPaths[i],
      designName: a.design.name,
      widthUnits: a.envelope.width,
      depthUnits: a.envelope.depth,
      heightUnits,
      quantity: a.quantity,
      filamentGrams: est.gramsFilament,
      printTimeMinutes: est.printTimeMinutes,
    });
  }

  return {
    exportable,
    meshExportable,
    itemExportable,
    manifestBins,
    skipped: {
      unlinkedBins,
      nonBinDesigns,
      missingDesigns,
      meshDesignsStepSkipped,
      imprintDesignsStepSkipped: imprintStepSkipped.size,
    },
    totals: { filamentGrams: totalGrams, printTimeMinutes: totalMinutes },
  };
}
