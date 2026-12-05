import { CONSTRAINTS } from '@/core/constants';
import { DEFAULT_BASEPLATE_PARAMS, migrateBaseplateParams } from '@/core/baseplateDefaults';
import { err, ok, validationImportFailed } from '@/core/result';
import type { Result, ValidationError } from '@/core/result';
import type { Layout, LayoutLibrary } from '@/core/types';
import { effectiveGridUnitMmY, gridUnits, heightUnits, mm } from '@/core/types';
import { measuredHeightUnits, tightestFit } from './drawerFit';

/**
 * A drawer described by its interior millimetres, carried in a URL such as
 * `/?drawer=297x525x60&name=IKEA%20Alex`. Content pages and the calculator
 * link here, so the format is public and must stay readable.
 */
export interface DrawerLinkSpec {
  readonly widthMm: number;
  readonly depthMm: number;
  readonly heightMm?: number;
  readonly name?: string;
  /** A grid in units with no measurement. The millimetres are then that grid at 42 mm. */
  readonly grid?: { readonly width: number; readonly depth: number };
  readonly bedMm?: { readonly width: number; readonly depth: number };
  /** Baseplate settings that differ from the ones the link would give, as an agent tool set them. */
  readonly plate?: Readonly<Record<string, unknown>>;
}

export const DRAWER_LINK_PARAM = 'drawer';
export const DRAWER_LINK_NAME_PARAM = 'name';
export const DRAWER_LINK_GRID_PARAM = 'grid';
export const DRAWER_LINK_BED_PARAM = 'bed';
export const DRAWER_LINK_PLATE_PARAM = 'plate';
/** Longest `plate` value, so a link stays far below what browsers and chat apps cut. */
export const DRAWER_LINK_PLATE_MAX_CHARS = 2048;
const LINK_GRID_PITCH_MM = 42;

const NUMBER = '(\\d+(?:\\.\\d+)?)';
const SIZE_PATTERN = new RegExp(`^${NUMBER}[x×]${NUMBER}(?:[x×]${NUMBER})?$`, 'i');

const PAIR_PATTERN = new RegExp(`^${NUMBER}[x×]${NUMBER}$`, 'i');

const isGridSize = (value: number): boolean =>
  Number.isInteger(value * 2) && value >= CONSTRAINTS.GRID_MIN && value <= CONSTRAINTS.GRID_MAX;

function pairOf(raw: string | null): { width: number; depth: number } | null {
  const match = raw === null ? null : PAIR_PATTERN.exec(raw.trim());
  return match === null ? null : { width: Number(match[1]), depth: Number(match[2]) };
}

export function encodePlateSettings(plate: Readonly<Record<string, unknown>>): string {
  const bytes = new TextEncoder().encode(JSON.stringify(plate));
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function plateOf(raw: string): Record<string, unknown> | null {
  if (raw.length > DRAWER_LINK_PLATE_MAX_CHARS || !/^[A-Za-z0-9_-]+$/.test(raw)) return null;
  try {
    const binary = atob(raw.replace(/-/g, '+').replace(/_/g, '/'));
    const json: unknown = JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(
        Uint8Array.from(binary, (char) => char.charCodeAt(0))
      )
    );
    return typeof json === 'object' && json !== null && !Array.isArray(json)
      ? (json as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function cleanName(raw: string | null): string | undefined {
  if (raw === null) return undefined;
  const cleaned = raw
    .replace(/\p{Cc}/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, CONSTRAINTS.NAME_MAX_LENGTH);
  return cleaned === '' ? undefined : cleaned;
}

/**
 * Reads a drawer link from a query string. `null` means the URL carries no
 * drawer at all; an error means it carries one the planner cannot use.
 */
export function parseDrawerLink(search: string): Result<DrawerLinkSpec, ValidationError> | null {
  const params = new URLSearchParams(search);
  const rawGrid = params.get(DRAWER_LINK_GRID_PARAM);
  const raw = params.get(DRAWER_LINK_PARAM) ?? rawGrid;
  if (raw === null) return null;
  const extras = linkExtras(params);
  if (extras === null) {
    return err(validationImportFailed(['Unrecognised print bed or baseplate settings']));
  }
  if (params.get(DRAWER_LINK_PARAM) === null) {
    const grid = pairOf(rawGrid);
    if (grid === null || !isGridSize(grid.width) || !isGridSize(grid.depth)) {
      return err(validationImportFailed([`Unrecognised grid size "${raw}"`]));
    }
    const name = cleanName(params.get(DRAWER_LINK_NAME_PARAM));
    return ok({
      widthMm: grid.width * LINK_GRID_PITCH_MM,
      depthMm: grid.depth * LINK_GRID_PITCH_MM,
      grid,
      ...(name !== undefined ? { name } : {}),
      ...extras,
    });
  }

  const match = SIZE_PATTERN.exec(raw.trim());
  if (match === null) {
    return err(validationImportFailed([`Unrecognised drawer size "${raw}"`]));
  }
  const [, width, depth, height] = match;
  const widthMm = Number(width);
  const depthMm = Number(depth);
  // An unmatched optional group is undefined at runtime though typed string.
  const heightMm = height ? Number(height) : undefined;
  // The sync and share servers reject a measurement outside these bounds, so
  // a layout built from one could never leave this device.
  const measurable = (value: number): boolean =>
    value >= CONSTRAINTS.MEASURED_MM_MIN && value <= CONSTRAINTS.MEASURED_MM_MAX;
  if (
    !measurable(widthMm) ||
    !measurable(depthMm) ||
    (heightMm !== undefined && !measurable(heightMm))
  ) {
    return err(validationImportFailed([`Drawer size "${raw}" is outside the measurable range`]));
  }

  const name = cleanName(params.get(DRAWER_LINK_NAME_PARAM));
  return ok({
    widthMm,
    depthMm,
    ...(heightMm !== undefined ? { heightMm } : {}),
    ...(name !== undefined ? { name } : {}),
    ...extras,
  });
}

const linkMm = (value: number): string => String(Math.round(value * 10) / 10);

/**
 * The link that opens a baseplate setup on the baseplate page as a new layout:
 * the drawer or the grid, then the print bed and the settings when it has them.
 * `parseDrawerLink` reads it back. Null when the settings are too long for a link.
 */
export function baseplateSetupLink(origin: string, spec: DrawerLinkSpec): string | null {
  const params = new URLSearchParams();
  if (spec.grid !== undefined) {
    params.set(DRAWER_LINK_GRID_PARAM, `${spec.grid.width}x${spec.grid.depth}`);
  } else {
    const height = spec.heightMm === undefined ? '' : `x${linkMm(spec.heightMm)}`;
    params.set(DRAWER_LINK_PARAM, `${linkMm(spec.widthMm)}x${linkMm(spec.depthMm)}${height}`);
  }
  if (spec.name !== undefined) params.set(DRAWER_LINK_NAME_PARAM, spec.name);
  if (spec.bedMm !== undefined) {
    params.set(DRAWER_LINK_BED_PARAM, `${linkMm(spec.bedMm.width)}x${linkMm(spec.bedMm.depth)}`);
  }
  if (spec.plate !== undefined && Object.keys(spec.plate).length > 0) {
    const plate = encodePlateSettings(spec.plate);
    if (plate.length > DRAWER_LINK_PLATE_MAX_CHARS) return null;
    params.set(DRAWER_LINK_PLATE_PARAM, plate);
  }
  return `${origin}/baseplate?${params.toString()}`;
}

/** The print bed and the baseplate settings of a link, or null when one of them does not read. */
function linkExtras(params: URLSearchParams): Pick<DrawerLinkSpec, 'bedMm' | 'plate'> | null {
  const rawBed = params.get(DRAWER_LINK_BED_PARAM);
  const rawPlate = params.get(DRAWER_LINK_PLATE_PARAM);
  const bedMm = pairOf(rawBed);
  const plate = rawPlate === null ? null : plateOf(rawPlate);
  const onBed = (value: number): boolean =>
    value >= CONSTRAINTS.PRINT_BED_MM_MIN && value <= CONSTRAINTS.PRINT_BED_MM_MAX;
  if (rawBed !== null && (bedMm === null || !onBed(bedMm.width) || !onBed(bedMm.depth))) {
    return null;
  }
  if (rawPlate !== null && plate === null) return null;
  return { ...(bedMm ? { bedMm } : {}), ...(plate ? { plate } : {}) };
}

// Clamped because an exact fit at a decimal pitch leaves float slack just under
// zero, which would floor to a negative padding.
const halfOf = (slackMm: number): number => Math.max(0, Math.floor((slackMm / 2) * 100) / 100);

/**
 * The layout a drawer link opens: whole grid units that fit inside the drawer,
 * the measurement kept beside them, and the leftover split evenly into
 * baseplate padding the way the baseplate panel's mm entry splits it.
 *
 * `base` must hold a single layer, as a fresh layout does; only that layer is
 * capped to the drawer height.
 */
export function buildDrawerLinkLayout(
  own: Layout,
  spec: DrawerLinkSpec,
  fallbackName: string,
  { allowHalf = false }: { readonly allowHalf?: boolean } = {}
): Result<Layout, ValidationError> {
  // A grid names units of 42 mm, and an agent tool fits a setup at 42 mm, so such a link takes
  // that pitch and not the reader's own. A plain drawer link fits the reader's pitch.
  const pinned = spec.grid !== undefined || spec.bedMm !== undefined || spec.plate !== undefined;
  const { gridUnitMmY: _pitchY, ...square } = own;
  const base: Layout = pinned ? { ...square, gridUnitMm: mm(LINK_GRID_PITCH_MM) } : own;
  if (spec.grid !== undefined) {
    if (!isGridSize(spec.grid.width) || !isGridSize(spec.grid.depth)) {
      return err(
        validationImportFailed([
          `Grid ${spec.grid.width} × ${spec.grid.depth} is outside ${CONSTRAINTS.GRID_MIN} to ${CONSTRAINTS.GRID_MAX} grid units`,
        ])
      );
    }
    return withLinkExtras(
      {
        ...base,
        name: spec.name ?? fallbackName,
        drawer: {
          width: gridUnits(spec.grid.width),
          depth: gridUnits(spec.grid.depth),
          height: base.drawer.height,
        },
        baseplateParams: {
          ...(base.baseplateParams ?? DEFAULT_BASEPLATE_PARAMS),
          syncWithLayout: true,
        },
      },
      spec
    );
  }
  const pitchX = base.gridUnitMm;
  const pitchY = effectiveGridUnitMmY(base);
  const minUnits = allowHalf ? CONSTRAINTS.GRID_MIN : 1;
  const fitsGrid = (sizeMm: number, pitch: number): boolean =>
    sizeMm >= minUnits * pitch && sizeMm <= CONSTRAINTS.GRID_MAX * pitch;
  if (!fitsGrid(spec.widthMm, pitchX) || !fitsGrid(spec.depthMm, pitchY)) {
    return err(
      validationImportFailed([
        `Drawer ${spec.widthMm} × ${spec.depthMm} mm is outside ${minUnits} to ${CONSTRAINTS.GRID_MAX} grid units`,
      ])
    );
  }

  // The padding must come from the slack of the grid actually used, so a half
  // unit taken from the slack is not also left as margin.
  const fit = tightestFit({ width: spec.widthMm, depth: spec.depthMm }, pitchX, pitchY, false);
  const width = allowHalf ? fit.width : fit.plainWidth;
  const depth = allowHalf ? fit.depth : fit.plainDepth;
  const drawerHeight =
    spec.heightMm !== undefined
      ? measuredHeightUnits(spec.heightMm, base.heightUnitMm)
      : base.drawer.height;
  const layerCap = Math.max(CONSTRAINTS.MIN_LAYER_HEIGHT, Math.floor(drawerHeight));

  const padX = halfOf(width.slackMm);
  const padY = halfOf(depth.slackMm);

  const layout: Layout = {
    ...base,
    name: spec.name ?? fallbackName,
    drawer: {
      width: gridUnits(width.units),
      depth: gridUnits(depth.units),
      height: heightUnits(drawerHeight),
      measuredMm: {
        width: spec.widthMm,
        depth: spec.depthMm,
        ...(spec.heightMm !== undefined ? { height: spec.heightMm } : {}),
      },
    },
    layers: base.layers.map((layer, index) =>
      index === 0 ? { ...layer, height: heightUnits(Math.min(layer.height, layerCap)) } : layer
    ),
    baseplateParams: {
      ...(base.baseplateParams ?? DEFAULT_BASEPLATE_PARAMS),
      syncWithLayout: true,
      paddingLeft: mm(padX),
      paddingRight: mm(padX),
      paddingFront: mm(padY),
      paddingBack: mm(padY),
    },
  };
  return withLinkExtras(layout, spec);
}

function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = Object.keys(left);
  return (
    keys.length === Object.keys(right).length &&
    keys.every((key) => Object.hasOwn(right, key) && sameJson(left[key], right[key]))
  );
}

function withLinkExtras(layout: Layout, spec: DrawerLinkSpec): Result<Layout, ValidationError> {
  const { printBedDepth: _depth, ...rest } = layout;
  const bedded: Layout =
    spec.bedMm === undefined
      ? layout
      : {
          ...rest,
          printBedSize: mm(spec.bedMm.width),
          ...(spec.bedMm.depth === spec.bedMm.width ? {} : { printBedDepth: mm(spec.bedMm.depth) }),
        };
  const { plate } = spec;
  if (plate === undefined) return ok(bedded);
  const cleaned = migrateBaseplateParams({ ...bedded.baseplateParams, ...plate });
  // The clean-up drops an unknown setting, moves a value into its range, and resets all
  // settings for one bad padding. An answer named these values, so the link then opens nothing.
  const kept = cleaned as unknown as Record<string, unknown>;
  // The clean-up stores a switch that is off as no key. Such a switch is known when the
  // clean-up keeps it on.
  const isOffSwitch = (key: string): boolean =>
    plate[key] === false &&
    Object.hasOwn(migrateBaseplateParams({ ...bedded.baseplateParams, [key]: true }), key);
  const held = Object.keys(plate).every((key) =>
    Object.hasOwn(kept, key) ? sameJson(kept[key], plate[key]) : isOffSwitch(key)
  );
  if (!held) return err(validationImportFailed(['Unrecognised baseplate settings']));
  // The generator reads the side of a half unit from the drawer while the plate follows the layout.
  const { fractionalEdgeX, fractionalEdgeY } = cleaned;
  return ok({
    ...bedded,
    drawer: {
      ...bedded.drawer,
      ...(Object.hasOwn(plate, 'fractionalEdgeX') && fractionalEdgeX ? { fractionalEdgeX } : {}),
      ...(Object.hasOwn(plate, 'fractionalEdgeY') && fractionalEdgeY ? { fractionalEdgeY } : {}),
    },
    baseplateParams: cleaned,
  });
}

/**
 * True for the empty layout a first visit seeds: the library's only entry,
 * created by this page load's initialization, still without bins. A drawer
 * link sizes that layout instead of leaving it behind as an empty extra.
 */
export function isFirstVisitLayout(
  library: LayoutLibrary,
  layout: Layout,
  seededThisLoad: boolean
): boolean {
  if (!seededThisLoad || library.entries.length !== 1) return false;
  const [only] = library.entries;
  return (
    only.id === library.activeLayoutId && layout.bins.length === 0 && layout.layers.length === 1
  );
}

/** Drops the drawer link from the address bar so a reload does not reapply it. */
export function clearDrawerLinkFromURL(): void {
  const url = new URL(window.location.href);
  url.searchParams.delete(DRAWER_LINK_PARAM);
  url.searchParams.delete(DRAWER_LINK_NAME_PARAM);
  url.searchParams.delete(DRAWER_LINK_GRID_PARAM);
  url.searchParams.delete(DRAWER_LINK_BED_PARAM);
  url.searchParams.delete(DRAWER_LINK_PLATE_PARAM);
  window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
}
