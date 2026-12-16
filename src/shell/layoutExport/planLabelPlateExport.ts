/**
 * Pure planning step for the swappable-label-plate half of a whole-layout
 * export.
 *
 * Enumerates socket-mode linked designs, derives their plate sets via the
 * same plan math that cut the sockets, multiplies by placed-bin quantities
 * (each socket wants its own plate), and shelf-packs everything onto
 * bed-sized sheets. The worker builds a sheet with one text style and one
 * color pair, so designs share sheets only when both match.
 *
 * A design whose single caption is blank prints each placed bin's layout label
 * on that plate, as its tab does. A blank row plate standing in for
 * compartments too narrow for their own takes the bin's label as well, or the
 * design name when the bin has none.
 */

import type { LabelSheetMode } from '@/core/store';
import type { Layout } from '@/core/types';
import type { FeatureColorConfig, TextStyleDefaults } from '@/shared/types/bin';
// Deep import (not the barrel): this code only runs inside the lazy
// layout-export chunk (same rationale as planLayoutBinExport's deep imports).
import { placedLabelPlates } from '@/features/bin-designer/utils/placedLabelPlates';
import { labelPlateColorKey } from '@/features/bin-designer/utils/labelPlateColors';
import { LABEL_PLATE_HEIGHT_MM, labelPlateWidthMm } from '@/shared/constants/labelPlates';
import type { LabelPlateIconId, LabelPlateWidthU } from '@/shared/constants/labelPlates';
import { withLayoutUnits } from '@/shared/generation/layoutUnits';
import type { LayoutUnits } from '@/shared/generation/layoutUnits';
import type { LoadedDesign } from './planLayoutBinExport';

/** A plate to pack: the plates of one design share a text size group. */
interface SheetPlate {
  readonly widthU: LabelPlateWidthU;
  readonly text: string;
  readonly icon?: LabelPlateIconId;
  readonly textSizeGroup: string;
}

/** One plate placed on a sheet, center coordinates in mm (sheet-centered). */
export interface PlacedLabelPlate extends SheetPlate {
  readonly position: readonly [number, number];
}

export interface LabelPlatePlanOptions {
  readonly sheets: LabelSheetMode;
  /** The export carries plate colors (a 3MF project), so they split sheets too. */
  readonly withColors: boolean;
}

export interface LabelPlateManifestEntry {
  readonly widthU: LabelPlateWidthU;
  readonly text: string;
  readonly icon?: LabelPlateIconId;
  readonly quantity: number;
}

export interface LabelPlateDesignPlates {
  readonly designName: string;
  readonly manifestPlates: readonly LabelPlateManifestEntry[];
  /** Plates skipped because they are wider than the usable print bed. */
  readonly oversizedCount: number;
}

/** Sheets built with one text style and one color pair. */
export interface LabelPlateSheetGroup {
  readonly textDefaults: TextStyleDefaults;
  /** Multi-color zones for 3MF paint_color (plate body + text). */
  readonly featureColors: FeatureColorConfig | undefined;
  readonly sheets: readonly (readonly PlacedLabelPlate[])[];
  /** Each sheet's file name without the extension, in `sheets` order. */
  readonly sheetNames: readonly string[];
  readonly designs: readonly LabelPlateDesignPlates[];
  /** Each design's captions on all the sheets, keyed by `textSizeGroup`. */
  readonly textSizeCaptions: Readonly<Record<string, readonly string[]>>;
}

export interface LabelPlateExportPlan {
  readonly groups: readonly LabelPlateSheetGroup[];
  readonly totalPlates: number;
}

/** Border kept clear around each sheet and gap between plates (mm). */
const SHEET_MARGIN = 10;
const SHEET_GAP = 4;

/**
 * Shelf-pack plates (already expanded to physical quantities) onto sheets of
 * `bedW × bedD` mm, widest-first so long plates anchor rows. Returns sheets
 * of centered plate positions. Callers must pre-filter plates to the usable
 * bed width — the packer places whatever it is given.
 */
function packSheets(
  plates: readonly SheetPlate[],
  bedW: number,
  bedD: number
): (readonly PlacedLabelPlate[])[] {
  const usableW = bedW - 2 * SHEET_MARGIN;
  const usableD = bedD - 2 * SHEET_MARGIN;
  const rowPitch = LABEL_PLATE_HEIGHT_MM + SHEET_GAP;
  const sorted = [...plates].sort((a, b) => b.widthU - a.widthU);

  const sheets: PlacedLabelPlate[][] = [];
  let current: { plates: { plate: SheetPlate; x: number; y: number }[] } = {
    plates: [],
  };
  let cursorX = 0;
  let cursorY = 0;

  const flush = (): void => {
    if (current.plates.length === 0) return;
    // Center the packed extent on the origin.
    const maxX = Math.max(...current.plates.map((p) => p.x + labelPlateWidthMm(p.plate.widthU)));
    const maxY = Math.max(...current.plates.map((p) => p.y + LABEL_PLATE_HEIGHT_MM));
    sheets.push(
      current.plates.map(({ plate, x, y }) => ({
        ...plate,
        position: [
          x + labelPlateWidthMm(plate.widthU) / 2 - maxX / 2,
          y + LABEL_PLATE_HEIGHT_MM / 2 - maxY / 2,
        ] as const,
      }))
    );
    current = { plates: [] };
    cursorX = 0;
    cursorY = 0;
  };

  for (const plate of sorted) {
    const w = labelPlateWidthMm(plate.widthU);
    if (cursorX > 0 && cursorX + w > usableW) {
      cursorX = 0;
      cursorY += rowPitch;
    }
    if (cursorY + LABEL_PLATE_HEIGHT_MM > usableD) {
      flush();
    }
    current.plates.push({ plate, x: cursorX, y: cursorY });
    cursorX += w + SHEET_GAP;
  }
  flush();
  return sheets;
}

function fileSlug(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'design'
  );
}

/** Object keys in sorted order, so two equal styles give one key. */
function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableJson(v)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

interface DesignPlates extends LabelPlateDesignPlates {
  readonly id: string;
  readonly plates: readonly SheetPlate[];
}

interface PendingGroup {
  readonly textDefaults: TextStyleDefaults;
  readonly featureColors: FeatureColorConfig | undefined;
  readonly designs: DesignPlates[];
}

export function planLabelPlateExport(
  layout: LayoutUnits & Pick<Layout, 'bins' | 'printBedSize' | 'printBedDepth'>,
  loaded: readonly LoadedDesign[],
  nozzleSizeMm: number,
  options: LabelPlatePlanOptions
): LabelPlateExportPlan {
  const { bins, printBedSize: bedWidthMm, printBedDepth: bedDepthMm = bedWidthMm } = layout;
  const designById = new Map(
    loaded.filter((l) => l.design?.params).map((l) => [l.id, l.design] as const)
  );

  const pending = new Map<string, PendingGroup>();
  let totalPlates = 0;

  for (const [id, design] of designById) {
    const params = design?.params;
    if (!design || !params) continue;
    const linkedBins = bins.filter((b) => b.linkedDesignId === id);
    if (linkedBins.length === 0) continue;

    const expanded = placedLabelPlates(
      withLayoutUnits(params, layout),
      design.name,
      linkedBins.map((b) => b.label),
      nozzleSizeMm
    );
    if (expanded.length === 0) continue;

    // Bed-fit guard: a plate wider than the usable bed (e.g. a 3U plate on
    // a small printer) cannot ship on any sheet — skip it and surface the
    // count so the manifest can say so instead of packing out of bounds.
    const usableW = bedWidthMm - 2 * SHEET_MARGIN;
    const physical = expanded.filter((p) => labelPlateWidthMm(p.widthU) <= usableW);
    const oversizedCount = expanded.length - physical.length;
    if (physical.length === 0 && oversizedCount === 0) continue;

    // Manifest quantities collapse identical (width, text) plates.
    const counts = new Map<string, LabelPlateManifestEntry>();
    for (const p of physical) {
      const key = `${p.widthU}|${p.icon ?? ''}|${p.text}`;
      const existing = counts.get(key);
      if (existing) {
        counts.set(key, { ...existing, quantity: existing.quantity + 1 });
      } else {
        counts.set(key, {
          widthU: p.widthU,
          text: p.text,
          ...(p.icon !== undefined ? { icon: p.icon } : {}),
          quantity: 1,
        });
      }
    }

    totalPlates += physical.length;
    // The builder overrides the margin on a plate, so it never splits sheets.
    const groupKey =
      options.sheets === 'perDesign'
        ? `design:${id}`
        : `${stableJson({ ...params.textDefaults, margin: 0 })}|${
            options.withColors ? labelPlateColorKey(params.featureColors) : ''
          }`;
    const group = pending.get(groupKey) ?? {
      textDefaults: params.textDefaults,
      featureColors: params.featureColors,
      designs: [],
    };
    pending.set(groupKey, group);
    group.designs.push({
      id,
      designName: design.name,
      manifestPlates: [...counts.values()],
      oversizedCount,
      plates: physical.map((p) => ({ ...p, textSizeGroup: id })),
    });
  }

  let sharedSheets = 0;
  const groups = [...pending.values()].map((group): LabelPlateSheetGroup => {
    const sheets = packSheets(
      group.designs.flatMap((d) => d.plates),
      bedWidthMm,
      bedDepthMm
    );
    const onSheets = group.designs.filter((d) => d.plates.length > 0);
    const sheetNames = sheets.map((_, i) =>
      onSheets.length === 1
        ? `${fileSlug(onSheets[0].designName)}_plates_${i + 1}`
        : `label-plates_${++sharedSheets}`
    );
    return {
      textDefaults: group.textDefaults,
      featureColors: group.featureColors,
      sheets,
      sheetNames,
      designs: group.designs.map(({ designName, manifestPlates, oversizedCount }) => ({
        designName,
        manifestPlates,
        oversizedCount,
      })),
      textSizeCaptions: Object.fromEntries(
        group.designs.map((d) => [d.id, d.plates.map((p) => p.text)])
      ),
    };
  });

  return { groups, totalPlates };
}
