import { effectiveGridUnitMmY } from '@/core/types';
import type { Layout } from '@/core/types';
import { isSeatedConnectorStyle } from '@/shared/types/bin';
import type { ExportFileNameConfig } from '@/shared/types/bin';
import { cornerCutsMatchVertices } from '@/shared/utils/cornerCutOutline';
import { padOutline } from '@/shared/utils/padOutline';
import type { BaseplateTiling } from '../types/tiling';

import { someSplitSeamHasNoRoom } from './connectorKeys';
import { layoutGenerationInput, plateScrewPadMm, type PlateLayout } from './layoutGenerationInput';
import { maxMountMagnetDepthForPlate } from './mountMagnetFit';
import { snapClipFitsPlate } from './snapClipFit';
import {
  evaluateStackPrint,
  planStackPrint,
  stackGroupsFromTiling,
  stackHeightCap,
  stackedPlateHeightMm,
} from './stackPrint';
import type { PhysicalStack, StackPrintStatus } from './stackPrint';

type StoredBaseplateParams = NonNullable<Layout['baseplateParams']>;
type PlateDrawer = { width: number; depth: number; outline?: Layout['drawer']['outline'] };

/** A STEP export cannot stack, so the page treats stacking as off for it. */
export function stackPrintActive(
  stored: StoredBaseplateParams,
  format: ExportFileNameConfig['format']
): boolean {
  return stored.stackPrint?.enabled === true && (format ?? 'stl') !== 'step';
}

export function exportedParams(
  stored: StoredBaseplateParams,
  format: ExportFileNameConfig['format']
): StoredBaseplateParams {
  return format === 'step' && stored.stackPrint !== undefined
    ? { ...stored, stackPrint: undefined }
    : stored;
}

/** none: no drawer shape, or the plate does not follow the layout. */
export function plateOutlineKind(
  drawer: PlateDrawer,
  stored: StoredBaseplateParams,
  gridUnitMm: number,
  gridUnitMmY: number
): 'none' | 'corners' | 'freeform' {
  const outline = drawer.outline;
  if (outline === undefined || stored.syncWithLayout === false) return 'none';
  const corners =
    outline.authoring?.kind === 'corners' &&
    outline.authoring.corners !== undefined &&
    cornerCutsMatchVertices(
      outline.vertices,
      drawer.width * gridUnitMm,
      drawer.depth * gridUnitMmY,
      outline.authoring.corners
    );
  return corners ? 'corners' : 'freeform';
}

/** Padding that folds a free drawer shape, which the build drops. */
export function shapedPaddingIgnored(
  drawer: PlateDrawer,
  stored: StoredBaseplateParams,
  gridUnitMm: number,
  gridUnitMmY: number
): boolean {
  return (
    drawer.outline !== undefined &&
    plateOutlineKind(drawer, stored, gridUnitMm, gridUnitMmY) === 'freeform' &&
    padOutline(drawer.outline, {
      left: stored.paddingLeft,
      right: stored.paddingRight,
      front: stored.paddingFront,
      back: stored.paddingBack,
    }) === null
  );
}

function takesSnapClips(
  stored: StoredBaseplateParams,
  tiling: BaseplateTiling | null,
  shaped: boolean
): boolean {
  return (
    tiling !== null &&
    (tiling.isSplit || (stored.connectorSlotsAllEdges === true && !shaped)) &&
    stored.connectorNubs === true &&
    stored.connectorStyle === 'snapClip'
  );
}

/** A snap clip that the plate is too thin for: the plate prints with no clip pockets. */
export function snapClipTooThin(
  stored: StoredBaseplateParams,
  tiling: BaseplateTiling | null,
  shaped: boolean,
  stackActive: boolean,
  snapClipFits: boolean
): boolean {
  return takesSnapClips(stored, tiling, shaped) && !stackActive && !snapClipFits;
}

/** A snap clip under an active stack: the build strips it, so the plates print with no connectors. */
export function snapClipStackStripped(
  stored: StoredBaseplateParams,
  tiling: BaseplateTiling | null,
  shaped: boolean,
  stackActive: boolean
): boolean {
  return takesSnapClips(stored, tiling, shaped) && stackActive;
}

export function wantsOuterSlots(stored: StoredBaseplateParams, stackActive: boolean): boolean {
  return (
    stored.connectorSlotsAllEdges === true &&
    stored.connectorNubs === true &&
    isSeatedConnectorStyle(stored.connectorStyle) &&
    !(stackActive && stored.connectorStyle === 'snapClip')
  );
}

export function outerSlotGaps(
  stored: StoredBaseplateParams,
  tiling: BaseplateTiling | null,
  shaped: boolean,
  stackActive: boolean
): 'shape' | readonly ('paddingLeft' | 'paddingRight' | 'paddingFront' | 'paddingBack')[] {
  if (tiling === null || !wantsOuterSlots(stored, stackActive)) return [];
  if (shaped && !tiling.isSplit) return 'shape';
  return (['paddingLeft', 'paddingRight', 'paddingFront', 'paddingBack'] as const).filter((side) =>
    tiling.pieces.some((piece) => piece[side] > 0)
  );
}

/** A seated key or clip style stays on while some seam has room, but a one-cell seam gets none. */
export function seatedStyleHasNoRoom(
  stored: StoredBaseplateParams,
  tiling: BaseplateTiling | null,
  stackActive: boolean,
  snapClipFits: boolean
): boolean {
  return (
    tiling?.isSplit === true &&
    someSplitSeamHasNoRoom(tiling) &&
    stored.connectorNubs === true &&
    (stored.connectorStyle === 'dovetailKey' ||
      (stored.connectorStyle === 'snapClip' && !stackActive && snapClipFits))
  );
}

/** The mount magnet depth past what the plate holds; a max of 0 means no hole fits at that diameter. */
export function mountMagnetsTooDeep(
  stored: StoredBaseplateParams,
  lowProfileBase: boolean,
  screwPadMm: number
): { readonly diameterMm: number; readonly maxMm: number } | null {
  const magnets = stored.mountMagnets;
  if (magnets?.enabled !== true) return null;
  const diameterMm = magnets.diameter;
  const maxMm = maxMountMagnetDepthForPlate(stored, diameterMm, lowProfileBase, screwPadMm);
  return magnets.depth > maxMm + 1e-9 ? { diameterMm, maxMm } : null;
}

export interface StackPrintStatusInput {
  readonly layout: PlateLayout;
  readonly stored: StoredBaseplateParams;
  readonly tiling: BaseplateTiling | null;
  readonly nozzleSizeMm: number;
  readonly maxPrintHeightMm: number;
  readonly gapMm: number;
}

export function stackPrintStatusOf(input: StackPrintStatusInput): {
  readonly status: StackPrintStatus;
  readonly plan: readonly PhysicalStack[];
} {
  const { layout, stored, tiling, maxPrintHeightMm, gapMm } = input;
  const copies = stored.stackPrint?.copies ?? 1;
  const { params: fullParams } = layoutGenerationInput(layout, stored, input.nozzleSizeMm);
  const groups = stackGroupsFromTiling(tiling, fullParams, copies);
  const plateMm = stackedPlateHeightMm(layout.lowProfileBase);
  const cap = stackHeightCap(maxPrintHeightMm, plateMm, gapMm);
  const plan = planStackPrint(
    tiling,
    fullParams,
    copies,
    cap,
    stored.stackPrint?.mixedSizes === true
  );
  const status: StackPrintStatus =
    stored.stackPrint?.mixedSizes === true && tiling?.isSplit
      ? plateMm > maxPrintHeightMm
        ? { kind: 'plateTooTall' }
        : plan.some((tower) => tower.copies > 1)
          ? { kind: 'ok' }
          : cap <= 1 && plan.length > 1
            ? { kind: 'buildHeightCapped' }
            : plan.length > 1
              ? { kind: 'incompatibleFootprints' }
              : { kind: 'singlePlate' }
      : evaluateStackPrint(groups, cap, plateMm, maxPrintHeightMm);
  return { status, plan };
}

export type PlateWarning =
  | { readonly kind: 'shapedPaddingIgnored' }
  | {
      readonly kind: 'stackPrint';
      readonly status: Exclude<StackPrintStatus['kind'], 'ok'>;
      readonly maxPrintHeightMm: number;
    }
  | { readonly kind: 'snapClipTooThin' }
  | { readonly kind: 'seamsWithoutConnector' }
  | { readonly kind: 'mountMagnetsTooDeep'; readonly diameterMm: number; readonly maxMm: number };

export interface PlateWarningInput {
  readonly layout: Layout;
  readonly stored: StoredBaseplateParams;
  /** The tiling of `stored`, as the page plans it. */
  readonly tiling: BaseplateTiling | null;
  readonly nozzleSizeMm: number;
  readonly maxPrintHeightMm: number;
  readonly format: ExportFileNameConfig['format'];
}

/** The baseplate panel's warnings about `stored`, in the panel's order. */
export function plateWarnings(input: PlateWarningInput): PlateWarning[] {
  const { layout, stored, tiling } = input;
  const warnings: PlateWarning[] = [];
  const gridUnitMmY = effectiveGridUnitMmY(layout);
  if (shapedPaddingIgnored(layout.drawer, stored, layout.gridUnitMm, gridUnitMmY)) {
    warnings.push({ kind: 'shapedPaddingIgnored' });
  }
  if (stored.stackPrint?.enabled === true) {
    const { status } = stackPrintStatusOf({
      layout,
      stored,
      tiling,
      nozzleSizeMm: input.nozzleSizeMm,
      maxPrintHeightMm: input.maxPrintHeightMm,
      gapMm: stored.stackPrint.gapMm,
    });
    if (status.kind !== 'ok') {
      warnings.push({
        kind: 'stackPrint',
        status: status.kind,
        maxPrintHeightMm: input.maxPrintHeightMm,
      });
    }
  }
  const stackActive = stackPrintActive(stored, input.format);
  const exported = exportedParams(stored, input.format);
  const lowProfileBase = layout.lowProfileBase === true;
  const plateLayout = { ...layout, baseplateParams: exported };
  const screwPadMm = plateScrewPadMm(plateLayout, input.nozzleSizeMm);
  const snapClipFits = snapClipFitsPlate(exported, lowProfileBase, input.nozzleSizeMm, screwPadMm);
  const { outline } = layoutGenerationInput(layout, stored, input.nozzleSizeMm).params;
  const shaped = outline !== undefined;
  if (snapClipTooThin(stored, tiling, shaped, stackActive, snapClipFits)) {
    warnings.push({ kind: 'snapClipTooThin' });
  }
  if (seatedStyleHasNoRoom(stored, tiling, stackActive, snapClipFits)) {
    warnings.push({ kind: 'seamsWithoutConnector' });
  }
  const tooDeep = stackActive ? null : mountMagnetsTooDeep(exported, lowProfileBase, screwPadMm);
  if (tooDeep !== null) warnings.push({ kind: 'mountMagnetsTooDeep', ...tooDeep });
  return warnings;
}
