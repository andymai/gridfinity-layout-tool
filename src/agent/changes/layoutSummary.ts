import { STAGING_ID, isFractional } from '@/core/constants';
import type { Bin, Layout, StoredBaseplateParams } from '@/core/types';
import { footprintRects, isShapedFootprint } from '@/shared/utils/binShape';
import { effectiveGridUnitMmY } from '@/core/types';
import { isFoundStamp } from '@/shared/utils/editStamp';
import { marginShows } from '@/shared/utils/marginEdit';
import { createFootprintCellSet } from '@/shared/utils/fill';
import { outlineBounds } from '@/shared/utils/drawerOutlineGeometry';
import { pointsOfOutline } from '@/shared/utils/outlinePoints';
import { drawerFrameOutline, drawerGridShift } from '@/shared/utils/outlineFrame';
import { hasLinkedDesignFacts } from '@/shared/utils/linkedDesignFacts';
import { placedOutsideMm } from '@/shared/utils/placedBody';
import type { GridShiftData } from '../contract/gridShift';
import { READER_LIMITS, outsideSize } from '@/agent/contract/reader';
import type { MyLayoutData } from '../contract/reader';

export const clip = (text: string, max: number): string => text.slice(0, max);
// A damaged timestamp can be finite and still no date, or a date past year 9999.
export function day(ms: number | undefined): string | null {
  if (ms === undefined || !Number.isFinite(ms) || isFoundStamp(ms)) return null;
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return null;
  const iso = date.toISOString();
  return /^\d{4}-\d{2}-\d{2}/.test(iso) ? iso.slice(0, 10) : null;
}

function freeCellsOnFirstLayer(layout: Layout): number {
  const first = layout.layers[0];
  const cells = Math.round(layout.drawer.width * 2) * Math.round(layout.drawer.depth * 2);
  const taken = createFootprintCellSet(layout.bins, first.id, layout, 0.5).size;
  return Math.max(0, cells - taken) / 4;
}

function outlineOf(layout: Layout): Pick<MyLayoutData, 'outline'> {
  const { outline } = layout.drawer;
  const points = outline === undefined ? null : pointsOfOutline(outline);
  return points === null ? {} : { outline: points };
}

function shapeOf(bin: Bin): Pick<MyLayoutData['bins'][number], 'shape' | 'moreShape'> {
  if (!isShapedFootprint(bin)) return {};
  const parts = footprintRects(bin);
  const shape = parts.slice(0, READER_LIMITS.SHAPE_PARTS);
  const more = parts.length - shape.length;
  return {
    shape: shape.map(({ x, y, width, depth }) => ({ x, y, width, depth })),
    ...(more > 0 ? { moreShape: more } : {}),
  };
}

const encoder = new TextEncoder();
const layoutBytes = (data: MyLayoutData): number =>
  encoder.encode(JSON.stringify({ layout: data })).length;

// Character limits cannot bound bytes: a CJK character takes three. Over the
// budget, items go first, from the last bin back, then whole bins, then the
// stash, and the counts of what was left out stay true.
function marginMmOf(plate: StoredBaseplateParams | undefined): Pick<MyLayoutData, 'marginMm'> {
  const sides = {
    left: plate?.paddingLeft ?? 0,
    right: plate?.paddingRight ?? 0,
    front: plate?.paddingFront ?? 0,
    back: plate?.paddingBack ?? 0,
  };
  const marginMm = Object.fromEntries(Object.entries(sides).filter(([, width]) => width > 0));
  return Object.keys(marginMm).length > 0 ? { marginMm } : {};
}

function marginOf(bin: Bin, layout: Layout): Pick<MyLayoutData['bins'][number], 'margin'> {
  if (!marginShows(bin, layout)) return {};
  const taper = bin.marginTaper?.enabled === true ? bin.marginTaper : undefined;
  return {
    margin: {
      extend: true,
      ...(taper === undefined
        ? {}
        : {
            taper:
              taper.profile === 'draft'
                ? { profile: taper.profile, angleDeg: taper.angleDeg ?? 0 }
                : { profile: taper.profile, bandHeight: taper.bandHeight, flare: taper.flare ?? 0 },
          }),
    },
  };
}

function outsideOf(bin: Bin, layout: Layout): Pick<MyLayoutData['bins'][number], 'outsideMm'> {
  if (bin.linkedDesignId !== undefined && !hasLinkedDesignFacts()) return {};
  const outside = placedOutsideMm(bin, layout);
  if (outside === null) return {};
  const checked = outsideSize.safeParse({
    width: tenth(outside.width),
    depth: tenth(outside.depth),
    ...(outside.leans ? { atTop: true } : {}),
  });
  return checked.success ? { outsideMm: checked.data } : {};
}

function withinBudget(data: MyLayoutData, reserved: number): MyLayoutData {
  const bins = [...data.bins];
  let fitted = data;
  const over = (): boolean => layoutBytes(fitted) > READER_LIMITS.LAYOUT_BYTES - reserved;
  for (let i = bins.length - 1; i >= 0 && over(); i--) {
    const bin = bins[i];
    if (bin.items.length === 0) continue;
    bins[i] = { ...bin, items: [], moreItems: bin.moreItems + bin.items.length };
    fitted = { ...fitted, bins: [...bins] };
  }
  while (over() && fitted.bins.length > 0) {
    fitted = { ...fitted, bins: fitted.bins.slice(0, -1), moreBins: fitted.moreBins + 1 };
  }
  while (over() && fitted.stashed.length > 0) {
    fitted = {
      ...fitted,
      stashed: fitted.stashed.slice(0, -1),
      moreStashed: fitted.moreStashed + 1,
    };
  }
  return fitted;
}

const tenth = (v: number): number => Math.round(v * 10) / 10 + 0;
const within = (v: number, limit: number): number => Math.min(limit, Math.max(-limit, v));

export function gridShiftOf(
  layout: Layout,
  baseplateParams: StoredBaseplateParams | undefined
): { gridShift?: GridShiftData } {
  const unitY = effectiveGridUnitMmY(layout);
  const shift = drawerGridShift(layout.drawer, baseplateParams, layout.gridUnitMm, unitY);
  if (shift === undefined) return {};
  const data: GridShiftData = {
    gridShiftX: shift.x,
    gridShiftY: shift.y,
    limitMm: { x: shift.limitX, y: shift.limitY },
  };
  const framed = drawerFrameOutline(layout.drawer, baseplateParams, layout.gridUnitMm, unitY);
  if (framed === undefined) return { gridShift: data };
  // The layout draws the cells from 0 to the grid size, and the framed shape around them.
  const b = outlineBounds(framed);
  const left = -b.minX;
  const right = b.maxX - layout.drawer.width * layout.gridUnitMm;
  const front = -b.minY;
  const back = b.maxY - layout.drawer.depth * unitY;
  return {
    gridShift: {
      ...data,
      marginsMm: { left: tenth(left), right: tenth(right), front: tenth(front), back: tenth(back) },
      centeredMm: {
        x: within(tenth(shift.x + (right - left) / 2), shift.limitX),
        y: within(tenth(shift.y + (back - front) / 2), shift.limitY),
      },
    },
  };
}

function selectionOf(
  layout: Layout,
  ids: readonly string[]
): NonNullable<MyLayoutData['selected']> {
  const wanted = new Set(ids);
  const bins = layout.bins.filter((bin) => wanted.has(bin.id));
  return {
    bins: bins
      .slice(0, READER_LIMITS.SELECTED)
      .map((bin) => ({ id: clip(bin.id, 64), label: clip(bin.label, 24) })),
    total: Math.min(bins.length, READER_LIMITS.COUNT),
  };
}

function halfUnitsOf(drawer: Layout['drawer']): Pick<MyLayoutData, 'halfUnits'> {
  const column = isFractional(drawer.width)
    ? { column: drawer.fractionalEdgeX === 'start' ? ('left' as const) : ('right' as const) }
    : {};
  const row = isFractional(drawer.depth)
    ? { row: drawer.fractionalEdgeY === 'start' ? ('front' as const) : ('back' as const) }
    : {};
  return 'column' in column || 'row' in row ? { halfUnits: { ...column, ...row } } : {};
}

/**
 * `selected` holds the ids that the editor selects, for a read of the layout
 * that it shows; a read of a stored layout has no selection. `reserved` is the
 * bytes of the read that are not the layout, such as the editor's screen.
 */
export function summarizeLayout(
  layout: Layout,
  modifiedAt?: number,
  selected?: readonly string[],
  reserved = 0
): MyLayoutData {
  const layerOf = new Map(layout.layers.map((layer, i) => [layer.id, i + 1]));
  const categoryOf = new Map(layout.categories.map((category) => [category.id, category.name]));
  const placed = layout.bins
    .filter((bin) => layerOf.has(bin.layerId))
    .map((bin) => ({ bin, layer: layerOf.get(bin.layerId) ?? 1 }))
    .sort((a, b) => a.layer - b.layer || a.bin.y - b.bin.y || a.bin.x - b.bin.x);
  const stashed = layout.bins.filter((bin) => bin.layerId === STAGING_ID);
  const measured = layout.drawer.measuredMm;
  const summary: MyLayoutData = {
    name: clip(layout.name, 64),
    modified: day(modifiedAt),
    grid: { width: layout.drawer.width, depth: layout.drawer.depth, height: layout.drawer.height },
    pitchMm: {
      x: layout.gridUnitMm,
      y: effectiveGridUnitMmY(layout),
      height: layout.heightUnitMm,
    },
    ...(measured
      ? {
          drawerMm: {
            width: measured.width,
            depth: measured.depth,
            ...(measured.height === undefined ? {} : { height: measured.height }),
          },
        }
      : {}),
    shaped:
      drawerFrameOutline(
        layout.drawer,
        layout.baseplateParams,
        layout.gridUnitMm,
        effectiveGridUnitMmY(layout)
      ) !== undefined,
    ...outlineOf(layout),
    ...gridShiftOf(layout, layout.baseplateParams),
    ...halfUnitsOf(layout.drawer),
    ...(layout.lowProfileBase === true ? { lowProfileBase: true as const } : {}),
    ...marginMmOf(layout.baseplateParams),
    printBedMm: { width: layout.printBedSize, depth: layout.printBedDepth ?? layout.printBedSize },
    magnets: layout.baseplateParams?.magnetHoles ?? null,
    layers: layout.layers.map((layer) => ({
      id: clip(layer.id, 64),
      name: clip(layer.name, 24),
      height: layer.height,
      bins: placed.filter((entry) => entry.bin.layerId === layer.id).length,
    })),
    categories: layout.categories
      .slice(0, 20)
      .map((category) => ({ id: clip(category.id, 64), name: clip(category.name, 24) })),
    freeCells: freeCellsOnFirstLayer(layout),
    bins: placed.slice(0, READER_LIMITS.BINS).map(({ bin, layer }) => {
      const items = bin.items ?? [];
      return {
        id: clip(bin.id, 64),
        label: clip(bin.label, 24),
        layer,
        x: bin.x,
        y: bin.y,
        width: bin.width,
        depth: bin.depth,
        height: bin.height,
        category: clip(categoryOf.get(bin.category) ?? '', 24),
        items: items.slice(0, READER_LIMITS.ITEMS_PER_BIN).map((item) => clip(item.name, 48)),
        moreItems: Math.max(0, items.length - READER_LIMITS.ITEMS_PER_BIN),
        ...(bin.locked === true ? { locked: true as const } : {}),
        ...(bin.linkedDesignId === undefined ? {} : { design: clip(bin.linkedDesignId, 64) }),
        ...shapeOf(bin),
        ...marginOf(bin, layout),
        ...outsideOf(bin, layout),
      };
    }),
    moreBins: Math.max(0, placed.length - READER_LIMITS.BINS),
    ...(selected === undefined ? {} : { selected: selectionOf(layout, selected) }),
    stashed: stashed.slice(0, READER_LIMITS.STASHED).map((bin) => ({
      id: clip(bin.id, 64),
      label: clip(bin.label, 24),
      width: bin.width,
      depth: bin.depth,
      height: bin.height,
      ...(bin.locked === true ? { locked: true as const } : {}),
    })),
    moreStashed: Math.max(0, stashed.length - READER_LIMITS.STASHED),
  };
  return withinBudget(summary, reserved);
}
