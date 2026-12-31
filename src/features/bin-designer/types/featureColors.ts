/**
 * Feature color types for multi-color bin design.
 *
 * Each non-lip zone stores a hex color directly. The lip is a 2-D grid:
 * an XY corner quadrant (front-left, front-right, back-right, back-left)
 * crossed with a Z height band (bottom→top). The user picks an active
 * corner count (1/2/4) and band count (1/2/4); the full 4×4 = 16 cells are
 * always stored so changing counts is non-destructive. Classification
 * collapses a raycast/centroid hit down to the active grid's canonical cell.
 */

import { FeatureTag } from '@/shared/types/generation';
import type { FaceGroupData } from '@/shared/types/generation';
import { isSocketlessBase } from './base';
import { floorTextHostBlock, type FloorTextHostParams } from '@/shared/utils/floorTextHost';
import { isPartialMask, type CellMask } from '@/shared/utils/cellMask';
import type { BaseStyle, WallTextSide } from './index';

/** Lip corner identifier — quadrant of the outer XY bbox. */
export type LipCorner = 'frontLeft' | 'frontRight' | 'backRight' | 'backLeft';

/** Lip band index — 0 = bottom (meets body), increasing upward to the rim. */
export type LipBand = 0 | 1 | 2 | 3;

/** Active corner / band counts. 1 collapses that axis to a single color. */
export type LipAxisCount = 1 | 2 | 4;

export const LIP_CORNERS: readonly LipCorner[] = [
  'frontLeft',
  'frontRight',
  'backRight',
  'backLeft',
] as const;

export const LIP_BANDS: readonly LipBand[] = [0, 1, 2, 3] as const;

export const LIP_AXIS_COUNTS: readonly LipAxisCount[] = [1, 2, 4] as const;

/** Default height (mm) of an accent band when the user first enables it. */
export const ACCENT_BAND_DEFAULT_MM = 2;
/** Smallest band height the UI/slider allows (0 renders nothing). */
export const ACCENT_BAND_MIN_MM = 0;
/**
 * One accent band: recolors the outermost `heightMm` of the bin body at one end
 * (measured in from the highest or lowest point of the body, text aside) a single
 * accent color, whether or not a stacking lip is present. Geometry past the cut
 * plane wins over every zone but text, including lip cells and the socket. Height
 * is absolute mm (slicer/layer-height agnostic).
 *
 * Bin body only. The lid and separately-printed feet are their own objects with
 * their own meshes, and each keeps its own zone color.
 */
export interface AccentBandConfig {
  readonly enabled: boolean;
  readonly heightMm: number;
  readonly color: string;
}

export interface BottomAccentConfig extends AccentBandConfig {
  /**
   * `floor` holds the band at the top of the floor, or of the texture on it, and
   * makes `heightMm` derived (`withFloorBand`). Absent means a fixed height.
   */
  readonly heightMode?: 'floor';
}

/**
 * Lip color grid. `cells` always holds all 16 `lip:<corner>:<band>` entries
 * (uniform shape, no optional keys) so toggling `corners`/`bands` never drops
 * a stored color — collapsed cells stay dormant and reappear when the count
 * grows back. `corners`/`bands` are the *active* axis sizes.
 */
export interface LipColorConfig {
  readonly corners: LipAxisCount;
  readonly bands: LipAxisCount;
  readonly cells: { readonly [cellId: string]: string };
}

export interface FeatureColorConfig {
  /** Whether multi-color zone editing is active for this design. When false,
   *  zone editors are hidden, the preview renders as a single body color, and
   *  3MF exports omit material indices. */
  readonly enabled: boolean;
  /** Body shell — bin walls and floor (FeatureTag.BASE + unclassified). */
  readonly body: string;
  readonly lip: LipColorConfig;
  readonly labelTab: string;
  /**
   * Print the label tab's support (brackets, solid or fillet under the shelf,
   * `FeatureTag.LABEL_SUPPORT`) in {@link labelTab} instead of {@link body}.
   * Body is the default because the support spans every layer from its foot
   * to the shelf, and a label colour there costs a filament swap on each.
   *
   * OPTIONAL and ABSENT unless true, for the same reason {@link lidLip} is:
   * `communityParamsFingerprint` hashes `params` wholesale.
   */
  readonly labelSupportsInLabelColor?: true;
  /** Gridfinity foot (FeatureTag.SOCKET — magnets, screws, baseplate fit). */
  readonly base: string;
  /** Scoop / front internal ramp (FeatureTag.SCOOP). */
  readonly scoop: string;
  /** Interior compartment dividers (FeatureTag.DIVIDER). */
  readonly dividers: string;
  /**
   * Engraved text on label tabs and adjacent to cutouts (FeatureTag.TEXT).
   * Defaults to the label-tab color so single-color users see no change;
   * multi-material printers can paint a contrasting filament here.
   */
  readonly text: string;
  /**
   * Click-lock lid (separate `<object>` in the 3MF). Lid has no FeatureTag
   * inside the bin mesh — it's classified by piece label at the 3MF assembly
   * step, not by per-triangle face groups. Defaults to body color so
   * single-color users see no change.
   */
  readonly lid: string;
  /**
   * The lid's own top-face lip (its stack grid), as a corner × band grid
   * matching {@link lip}. Only meaningful when the lid is stackable — without a
   * stack grid there is no `FeatureTag.LID_LIP` geometry to paint.
   *
   * OPTIONAL and ABSENT when the whole lid lip matches {@link lid}, for the same
   * reason `BaseConfig.tile` is: `communityParamsFingerprint` hashes `params`
   * wholesale, so an always-present new field would shift the fingerprint of
   * every already-published design and break the community duplicate guard.
   * Absent therefore means "inherits {@link lid}", which is also exactly how a
   * design saved before this field existed should render.
   */
  readonly lidLip?: LipColorConfig;
  readonly topAccent: AccentBandConfig;
  /**
   * Bottom accent band, measured UP from the body mesh's lowest point — the
   * mirror of {@link topAccent}, and the reason both are described by one
   * {@link AccentBandConfig}.
   *
   * OPTIONAL and ABSENT until used, for the same reason {@link lidLip} is:
   * `communityParamsFingerprint` hashes `params` wholesale, so an
   * always-present new field would shift the fingerprint of every already-
   * published design and break the community duplicate guard.
   */
  readonly bottomAccent?: BottomAccentConfig;
}

/** A lip cell zone id, `lip:${corner}:${band}`. */
export type LipCellZone = `lip:${LipCorner}:${LipBand}`;

/**
 * A LID lip cell zone id. The lid's stack grid (`FeatureTag.LID_LIP`) is its
 * top-face perimeter lip, and it gets the same corner × band grid the bin lip
 * does — this is the "colour selector for the top lip" a lid previously lacked.
 *
 * Kept as its own zone family rather than reusing {@link LipCellZone} because
 * the two live on DIFFERENT OBJECTS: the bin lip is classified inside the bin
 * mesh, the lid lip inside the separately-generated lid mesh. Sharing one
 * family would make a single stored colour paint both.
 */
export type LidLipCellZone = `lidLip:${LipCorner}:${LipBand}`;

/**
 * All editable color zones — each backed by exactly one hex color.
 *
 * The lip splits into 16 `lip:<corner>:<band>` cells; the bare 'lip'
 * identifier is reserved for hover (highlighting the whole lip on
 * group-header hover) and is not a settable color slot.
 */
export type ColorZone =
  | 'body'
  | LipCellZone
  | 'labelTab'
  | 'base'
  | 'scoop'
  | 'dividers'
  | 'text'
  | 'lid'
  | LidLipCellZone
  | 'topAccent'
  | 'bottomAccent';

/** Hover target — accepts every ColorZone plus the lip group headers. */
export type HoverableZone = ColorZone | 'lip' | 'lidLip';

export function lipCellZone(corner: LipCorner, band: LipBand): LipCellZone {
  return `lip:${corner}:${band}` as const;
}

export function lidLipCellZone(corner: LipCorner, band: LipBand): LidLipCellZone {
  return `lidLip:${corner}:${band}` as const;
}

/** All 16 lip cell ids in canonical order (corner-major, band-minor). */
export const LIP_CELL_ZONES: readonly LipCellZone[] = LIP_CORNERS.flatMap((corner) =>
  LIP_BANDS.map((band) => lipCellZone(corner, band))
);

/** The lid-lip counterparts, same canonical order. */
export const LID_LIP_CELL_ZONES: readonly LidLipCellZone[] = LIP_CORNERS.flatMap((corner) =>
  LIP_BANDS.map((band) => lidLipCellZone(corner, band))
);

const LIP_CELL_RE = /^lip:(frontLeft|frontRight|backRight|backLeft):([0-3])$/;
const LID_LIP_CELL_RE = /^lidLip:(frontLeft|frontRight|backRight|backLeft):([0-3])$/;

/** Parse a lip cell zone id back to its corner/band, or null if not a lip cell. */
export function parseLipCell(zone: string): { corner: LipCorner; band: LipBand } | null {
  const m = LIP_CELL_RE.exec(zone);
  if (!m) return null;
  return { corner: m[1] as LipCorner, band: Number(m[2]) as LipBand };
}

/** Parse a LID lip cell zone id, or null if not one. */
export function parseLidLipCell(zone: string): { corner: LipCorner; band: LipBand } | null {
  const m = LID_LIP_CELL_RE.exec(zone);
  if (!m) return null;
  return { corner: m[1] as LipCorner, band: Number(m[2]) as LipBand };
}

/** Collapse a raw (corner, band) to the canonical LID lip cell of the active grid. */
export function collapseLidLipCell(
  corner: LipCorner,
  band: LipBand,
  counts: { corners: LipAxisCount; bands: LipAxisCount }
): LidLipCellZone {
  // Reuses the bin-lip folding rule verbatim, then re-prefixes, so the two
  // grids can never disagree about which quadrant a centroid belongs to.
  const folded = collapseLipCell(corner, band, counts);
  const parsed = parseLipCell(folded);
  return lidLipCellZone(parsed?.corner ?? corner, parsed?.band ?? band);
}

/**
 * Collapse a raw (corner, band) to the canonical cell of the active grid.
 * Corner: 1 → frontLeft; 2 → front/back (frontLeft / backLeft); 4 → as-is.
 * Band: already classified into `0..bands-1` by `classifyLipBand`, so the
 * band index is canonical — only the corner axis needs folding here.
 */
export function collapseLipCell(
  corner: LipCorner,
  band: LipBand,
  counts: { corners: LipAxisCount; bands: LipAxisCount }
): LipCellZone {
  let c: LipCorner = corner;
  if (counts.corners === 1) {
    c = 'frontLeft';
  } else if (counts.corners === 2) {
    // Front/back split: collapse left/right within each half to the left key.
    c = corner === 'frontRight' ? 'frontLeft' : corner === 'backRight' ? 'backLeft' : corner;
  }
  return lipCellZone(c, band);
}

/** All 16 cells set to the same hex — used for defaults and migration. */
export function makeUniformLipCells(hex: string): { [cellId: string]: string } {
  const cells: { [cellId: string]: string } = {};
  for (const id of LIP_CELL_ZONES) cells[id] = hex;
  return cells;
}

function clampLipAxis(n: unknown): LipAxisCount {
  return n === 2 ? 2 : n === 4 ? 4 : 1;
}

/**
 * Apply a patch to the bottom band. A height without a mode ends the follow, or
 * the next sync of the derived values would write over it.
 */
export function mergeBottomAccent(
  current: BottomAccentConfig,
  patch: Partial<BottomAccentConfig>
): BottomAccentConfig {
  const { heightMode, ...band } = { ...current, ...patch };
  const fixed = patch.heightMm !== undefined && patch.heightMode === undefined;
  return heightMode === undefined || fixed ? band : { ...band, heightMode };
}

/**
 * Apply a partial lip patch, merging `cells` entry-by-entry so a single-cell
 * write (or a corner/band count change) never drops the other stored cells —
 * count changes stay non-destructive.
 */
export function mergeLipConfig(
  current: LipColorConfig,
  patch: Partial<LipColorConfig>
): LipColorConfig {
  return {
    ...current,
    ...patch,
    cells: patch.cells ? { ...current.cells, ...patch.cells } : current.cells,
  };
}

/**
 * Coerce a persisted lip value of any era (legacy 4-corner object, or the
 * current grid) into a full {@link LipColorConfig}. Used when applying a saved
 * color palette, whose stored lip shape isn't run through the design migrator.
 */
export function normalizePaletteLip(raw: unknown, fallback: string): LipColorConfig {
  if (raw && typeof raw === 'object') {
    const o = raw as Record<string, unknown>;
    if ('cells' in o || 'corners' in o || 'bands' in o) {
      const cells = makeUniformLipCells(fallback);
      const rawCells = o.cells;
      if (rawCells && typeof rawCells === 'object') {
        for (const id of LIP_CELL_ZONES) {
          const v = (rawCells as Record<string, unknown>)[id];
          if (typeof v === 'string') cells[id] = v;
        }
      }
      return { corners: clampLipAxis(o.corners), bands: clampLipAxis(o.bands), cells };
    }
    // Legacy 4-corner palette → canonicalize to a uniform 1×1 grid.
    const fl = typeof o.frontLeft === 'string' ? o.frontLeft : fallback;
    return { corners: 1, bands: 1, cells: makeUniformLipCells(fl) };
  }
  return { corners: 1, bands: 1, cells: makeUniformLipCells(fallback) };
}

/**
 * Canonical zone ordering. Used as both the iteration order for full-zone
 * walks and the index for the 3D preview's per-zone material array — body
 * at 0 makes it the natural fallback for triangles outside any face group.
 * The 16 lip cells occupy fixed slots so `zoneIndex` stays stable when the
 * user changes corner/band counts (no material-index churn mid-session).
 */
export const ZONE_ORDER: readonly ColorZone[] = [
  'body',
  ...LIP_CELL_ZONES,
  'labelTab',
  'base',
  'scoop',
  'dividers',
  'text',
  'lid',
  'topAccent',
  // APPENDED, never spliced in beside the bin lip cells. `zoneIndex` is the
  // preview's per-zone material array index; inserting here would renumber
  // every zone after the insertion point and churn materials mid-session.
  ...LID_LIP_CELL_ZONES,
  'bottomAccent',
] as const;

/** Position of a zone in ZONE_ORDER. */
export function zoneIndex(zone: ColorZone): number {
  return ZONE_ORDER.indexOf(zone);
}

/**
 * The Z span a band measures from: every triangle but text. Embossed glyphs stand
 * proud of the surface they sit on, so counting them would lift the band by the
 * emboss height and take that much off the model it paints. `indices` is absent
 * on the exporter's flat buffer, whose corners are already in triangle order.
 */
function modelZExtent(
  vertices: ArrayLike<number>,
  faceGroups: readonly FaceGroupData[],
  indices?: ArrayLike<number>
): { readonly min: number; readonly max: number } {
  const cornerCount = indices?.length ?? vertices.length / 3;
  const isText = new Uint8Array(cornerCount / 3);
  for (const group of faceGroups) {
    if (group.tag === FeatureTag.TEXT) {
      isText.fill(1, group.start / 3, (group.start + group.count) / 3);
    }
  }
  let min = Infinity;
  let max = -Infinity;
  for (let corner = 0; corner < cornerCount; corner++) {
    if (isText[Math.floor(corner / 3)] === 1) continue;
    const z = vertices[(indices ? indices[corner] : corner) * 3 + 2];
    if (z < min) min = z;
    if (z > max) max = z;
  }
  return { min, max };
}

/**
 * The Z plane above which geometry becomes the top-accent color, or null when
 * the accent is off (disabled, non-positive height, or an empty mesh). The
 * band hangs `heightMm` down from the mesh's highest point. Callers pass the
 * bin-body mesh top (the lid is a separate object and never contributes here).
 */
export function topAccentCutZ(topAccent: AccentBandConfig, meshTopZ: number): number | null {
  if (!accentBandActive(topAccent) || !Number.isFinite(meshTopZ)) return null;
  return meshTopZ - topAccent.heightMm;
}

/**
 * The Z plane at or below which geometry becomes the bottom-accent color — the
 * mirror of {@link topAccentCutZ}, rising `heightMm` from the mesh's lowest
 * point. Null when the band is off or absent.
 */
export function bottomAccentCutZ(
  bottomAccent: AccentBandConfig | undefined,
  meshBottomZ: number
): number | null {
  if (!bottomAccent || !accentBandActive(bottomAccent) || !Number.isFinite(meshBottomZ)) {
    return null;
  }
  return meshBottomZ + bottomAccent.heightMm;
}

/** True when an accent band paints anything (enabled with positive height).
 *  Fully determined by the config — unlike scoop/dividers, it needs no external
 *  feature flag — so preview/export can derive its activeness without relying on
 *  a caller-supplied active-zone set. */
export function accentBandActive(band: {
  readonly enabled: boolean;
  readonly heightMm: number;
}): boolean {
  return band.enabled && band.heightMm > 0;
}

/** The two accent cut planes, or null per band that paints nothing. */
export interface AccentCutPlanes {
  readonly topZ: number | null;
  readonly bottomZ: number | null;
}

/**
 * Resolve both accent cut planes against a mesh, in one place, so the preview,
 * the 3MF exporter and the hit-test path can never disagree about them.
 *
 * Scans the vertex buffer only when a band is actually live — the common case
 * is neither, and the scan is O(vertexCount) on every preview update.
 *
 * OVERLAP: on a bin shorter than the two bands combined the bottom plane is
 * clamped UP to the top plane, so the bands meet and tile the body instead of
 * fighting over the middle. A bottom band that follows the floor keeps its
 * height instead, or the floor would take the color of the top band. Neither
 * stored height is touched, so shrinking a bin and growing it back restores
 * both bands at their authored sizes.
 */
export function accentCutPlanes(
  c: FeatureColorConfig,
  vertices: ArrayLike<number>,
  faceGroups: readonly FaceGroupData[],
  indices?: ArrayLike<number>
): AccentCutPlanes {
  const topLive = accentBandActive(c.topAccent);
  const bottomLive = c.bottomAccent !== undefined && accentBandActive(c.bottomAccent);
  if (!topLive && !bottomLive) return { topZ: null, bottomZ: null };

  const extent = modelZExtent(vertices, faceGroups, indices);
  const topZ = topLive ? topAccentCutZ(c.topAccent, extent.max) : null;
  const rawBottomZ = bottomLive ? bottomAccentCutZ(c.bottomAccent, extent.min) : null;
  if (rawBottomZ === null || topZ === null) return { topZ, bottomZ: rawBottomZ };
  if (c.bottomAccent?.heightMode === 'floor') {
    return { topZ: Math.max(topZ, rawBottomZ), bottomZ: rawBottomZ };
  }
  return { topZ, bottomZ: Math.min(rawBottomZ, topZ) };
}

/**
 * `activeZones` with each live accent band unioned in. The bands are derived
 * from the config rather than taken on trust, so a caller that assembled its
 * zone set without them (the 3D preview does) still has `isSingleColor` account
 * for the accent colors instead of short-circuiting the design to one material.
 * Returns the input untouched when there is nothing to add.
 */
export function withAccentZones(
  activeZones: ReadonlySet<ColorZone>,
  cuts: AccentCutPlanes
): ReadonlySet<ColorZone> {
  const missing: ColorZone[] = [];
  if (cuts.topZ !== null && !activeZones.has('topAccent')) missing.push('topAccent');
  if (cuts.bottomZ !== null && !activeZones.has('bottomAccent')) missing.push('bottomAccent');
  if (missing.length === 0) return activeZones;
  const next = new Set(activeZones);
  for (const zone of missing) next.add(zone);
  return next;
}

export function getZoneColor(c: FeatureColorConfig, z: ColorZone): string {
  switch (z) {
    case 'body':
      return c.body;
    case 'labelTab':
      return c.labelTab;
    case 'base':
      return c.base;
    case 'scoop':
      return c.scoop;
    case 'dividers':
      return c.dividers;
    case 'text':
      return c.text;
    case 'lid':
      return c.lid;
    case 'topAccent':
      return c.topAccent.color;
    case 'bottomAccent':
      // Absent band → body, so an unused zone dedups into the body material
      // rather than adding a slot nothing paints.
      return c.bottomAccent?.color ?? c.body;
    default:
      // A lid-lip cell must be resolved BEFORE the bin-lip fallback below —
      // both are template-literal families reaching the same `default`, so
      // without this branch a lid cell would silently read the bin lip's colour
      // and the two grids would appear welded together.
      // `lidLip.cells` is a plain LipColorConfig, so it is keyed by the
      // `lip:...` cell ids `makeUniformLipCells` produces. Re-form the key
      // rather than slicing the prefix off the zone id.
      {
        const lidCell = parseLidLipCell(z);
        if (lidCell) {
          // Absent grid → the whole lid lip is the lid colour.
          return c.lidLip?.cells[lipCellZone(lidCell.corner, lidCell.band)] ?? c.lid;
        }
      }
      // lip cell — fall back to body for a missing/legacy cell.
      return c.lip.cells[z] ?? c.body;
  }
}

/**
 * Maps a non-LIP FeatureTag to its ColorZone. LIP returns null because
 * lip faces need centroid-based classification into one of the grid cells.
 */
export function featureTagToColorZone(
  tag: number,
  labelSupportsInLabelColor = false
): ColorZone | null {
  switch (tag) {
    case FeatureTag.LABEL_TAB:
      return 'labelTab';
    case FeatureTag.LABEL_SUPPORT:
      return labelSupportsInLabelColor ? 'labelTab' : 'body';
    case FeatureTag.SOCKET:
      return 'base';
    case FeatureTag.SCOOP:
      return 'scoop';
    case FeatureTag.DIVIDER:
      return 'dividers';
    case FeatureTag.TEXT:
      return 'text';
    case FeatureTag.LIP:
      return null;
    case FeatureTag.LID_LIP:
      // Like LIP: needs centroid classification into a grid cell, so the caller
      // resolves it rather than taking a flat zone.
      return null;
    case FeatureTag.LID_BODY:
      return 'lid';
    case FeatureTag.LID_GRIP:
      // The grip relief cuts the lid's own skirt, and its bin-side dip cuts the
      // stacking lip. Both are treated like the surfaces they were cut from —
      // `null` sends them through the same centroid classification `LIP` and
      // `LID_LIP` use, rather than dropping a notch of body colour into the
      // middle of a per-cell lip.
      return null;
    default:
      return 'body';
  }
}

const SHORTHAND_HEX = /^#[0-9a-f]{3}$/;

/**
 * Canonicalize a hex color string for case/length-insensitive comparison and
 * deduplication. Lowercases and expands 3-char shorthand (`#rgb` → `#rrggbb`)
 * so legacy/imported configs with mixed conventions collapse to one slot in
 * the 3MF basematerials section. Inputs that don't look like recognized hex
 * forms pass through unchanged (lowercased).
 */
export function normalizeHex(hex: string): string {
  const lower = hex.toLowerCase();
  if (SHORTHAND_HEX.test(lower)) {
    return `#${lower[1]}${lower[1]}${lower[2]}${lower[2]}${lower[3]}${lower[3]}`;
  }
  return lower;
}

/**
 * True when every zone in `activeZones` matches body. Required because
 * forgetting to filter out hidden-feature zones would flag a single-color
 * design as multi-color from a stale recolor on a disabled feature (the
 * exact bug we hit when the preview and exporter gated differently).
 * Pass `ZONE_ORDER` (or `new Set(ZONE_ORDER)`) for an unconditional check.
 */
export function isSingleColor(
  c: FeatureColorConfig,
  activeZones: ReadonlySet<ColorZone> | readonly ColorZone[]
): boolean {
  // Normalize in lockstep with `resolveColorMapping` — otherwise a mixed-case
  // or mixed-length design (body `#FFF` + text `#ffffff`) would skip the
  // early-exit and emit a `<basematerials>` section with a single material
  // instead of returning null (no basematerials).
  const ref = normalizeHex(c.body);
  for (const z of activeZones) {
    if (normalizeHex(getZoneColor(c, z)) !== ref) return false;
  }
  return true;
}

/**
 * Floor text asks whether the floor survives, which reads the bin style and,
 * under detachable feet, the footprint. Absent fields read as a standard bin
 * with a closed floor, for callers that never carry floor text.
 */
type FloorHostInputs = Partial<Omit<FloorTextHostParams, 'cellMask' | 'base'>>;

/**
 * Subset of `BinParams` that determines which zones are visually
 * meaningful. Declared structurally to avoid a circular import on
 * the full `BinParams` type.
 */
export interface ActiveZonesParams extends FloorHostInputs {
  readonly base: {
    readonly style: BaseStyle;
    readonly stackingLip: boolean;
  } & Partial<FloorTextHostParams['base']>;
  readonly label: {
    readonly enabled: boolean;
    readonly mode?: 'text' | 'socket';
    /** Full-width tabs read `rowTexts` instead of `compartmentTexts`. */
    readonly span?: boolean;
    readonly rowTexts?: readonly string[];
  };
  readonly scoop: { readonly enabled: boolean };
  readonly lid: {
    readonly enabled: boolean;
    readonly stackableTop?: boolean;
    readonly stackLipOnly?: boolean;
    readonly separateStackPlate?: boolean;
    readonly attachment?: string;
    /** Lid text elements carry their caption like a bin cutout label does. */
    readonly cutouts?: readonly CaptionedShape[];
  };
  readonly compartments: {
    readonly cells: readonly number[];
    readonly compartmentTexts?: readonly string[];
    /** Socket plates' hardware icons, which print in the Text colour too. */
    readonly labelIcons?: readonly (string | null)[];
  };
  readonly cutouts?: readonly CaptionedShape[];
  /** Wall, lid and floor text activate the `text` zone. Mirrors the worker
   *  gates: polygon bins skip wall and lid text (see `wallTextLayout.ts`,
   *  `resolveLidInputs`), solid bins carry wall text like hollow ones. */
  readonly surfaceText?: {
    readonly walls?: Readonly<Partial<Record<WallTextSide, string>>>;
    readonly lidText?: string;
    readonly floorText?: string;
  };
  readonly cellMask?: CellMask;
  /**
   * Active lip color-grid sizes. Determines which lip cells are exposed as
   * editable/active zones. Absent → treated as a uniform 1×1 lip (single
   * canonical cell), matching the pre-grid behavior.
   */
  readonly featureColors?: {
    readonly lip: { readonly corners: LipAxisCount; readonly bands: LipAxisCount };
    /** Active lid-lip grid sizes. Absent → a uniform 1×1 grid. */
    readonly lidLip?: { readonly corners: LipAxisCount; readonly bands: LipAxisCount };
    /**
     * Accent bands. Each is exposed as an active zone whenever it's enabled
     * with a positive height — they're independent of the lip and every other
     * feature.
     */
    readonly topAccent?: { readonly enabled: boolean; readonly heightMm: number };
    readonly bottomAccent?: { readonly enabled: boolean; readonly heightMm: number };
  };
}

/** Canonical active lip cells for the given corner/band counts. */
/** Active corner quadrants, in left→right display order, for a corner count. */
export function activeCornerColumns(corners: LipAxisCount): LipCorner[] {
  if (corners === 1) return ['frontLeft'];
  if (corners === 2) return ['frontLeft', 'backLeft'];
  return ['frontLeft', 'frontRight', 'backRight', 'backLeft'];
}

export function activeLipCells(counts: {
  corners: LipAxisCount;
  bands: LipAxisCount;
}): LipCellZone[] {
  const corners = activeCornerColumns(counts.corners);
  const bands = LIP_BANDS.slice(0, counts.bands);
  return corners.flatMap((corner) => bands.map((band) => lipCellZone(corner, band)));
}

/** The lid-lip counterpart, so both grids expose cells by the same rule. */
export function activeLidLipCells(counts: {
  corners: LipAxisCount;
  bands: LipAxisCount;
}): LidLipCellZone[] {
  const corners = activeCornerColumns(counts.corners);
  const bands = LIP_BANDS.slice(0, counts.bands);
  return corners.flatMap((corner) => bands.map((band) => lidLipCellZone(corner, band)));
}

/**
 * True when every active lip cell shares one color — i.e. the grid renders as a
 * single color and the seam split can be skipped (no boundaries to honor).
 */
export function lipCellsUniform(lip: LipColorConfig): boolean {
  const active = activeLipCells({ corners: lip.corners, bands: lip.bands });
  if (active.length <= 1) return true;
  const first = lip.cells[active[0]];
  return active.every((zone) => lip.cells[zone] === first);
}

export interface CaptionedShape {
  readonly shape?: string;
  readonly hidden?: boolean;
  readonly engraveLabel?: boolean;
  readonly labelMode?: string;
  readonly labelIcon?: string;
  readonly label: string;
  /** A repeat's per-copy captions; the master's label covers copies past its end. */
  readonly array?: { readonly labels?: readonly string[] };
}

/**
 * Lettering the shape prints: engraved beside it, or carried on its swappable
 * plate in socket mode, where an icon alone is lettering too.
 */
export function hasCaption(c: CaptionedShape): boolean {
  if (c.engraveLabel !== true || c.hidden === true) return false;
  const words =
    c.label.trim().length > 0 || (c.array?.labels ?? []).some((l) => l.trim().length > 0);
  const onPlate = c.labelMode === 'socket' && c.shape !== 'text';
  return words || (onPlate && c.labelIcon !== undefined);
}

/**
 * Lid caption or lid text elements, gated as the lid builds them: a capping
 * lid's full stack grid leaves no face to write on and polygon lids skip both,
 * while a sliding lid is a plain plate whose text elements always have one.
 */
export function lidTextHosts(p: ActiveZonesParams): {
  readonly caption: boolean;
  readonly elements: readonly CaptionedShape[];
} {
  const slide = p.lid.attachment === 'slide';
  const gridOwnsTop = !slide && p.lid.stackableTop === true && p.lid.stackLipOnly !== true;
  const polygon = isPartialMask(p.cellMask);
  const caption = !gridOwnsTop && !polygon && (p.surfaceText?.lidText ?? '').trim() !== '';
  const elements =
    slide || (!gridOwnsTop && !polygon)
      ? (p.lid.cutouts ?? []).filter(
          (c) => c.shape === 'text' && c.hidden !== true && hasCaption(c)
        )
      : [];
  return { caption, elements };
}

function hasLidText(p: ActiveZonesParams): boolean {
  const { caption, elements } = lidTextHosts(p);
  return caption || elements.length > 0;
}

/**
 * The set of zones whose color a user can actually see in the current
 * configuration. Used uniformly by the panel (row visibility), the 3D
 * preview (multi-color gating), and the 3MF exporter — keeping them
 * aligned prevents drift like "preview reports single-color while the
 * exporter writes a multi-material 3MF because of a stale lip cell".
 */
export function computeActiveZones(p: ActiveZonesParams): ReadonlySet<ColorZone> {
  const cells = p.compartments.cells;
  const firstCell = cells[0] ?? 0;
  const hasDividers = cells.length > 1 && cells.some((c) => c !== firstCell);
  // Socket-mode tabs move the caption onto a swappable plate, whose markings
  // (an icon included) print in the Text colour like engraved tab text.
  // Span mode reads `label.rowTexts`, not `compartmentTexts` — missing
  // it here would drop the text colour zone from a spanning design's export.
  const tabTexts = p.label.span === true ? p.label.rowTexts : p.compartments.compartmentTexts;
  // Full-width (spanning) plates carry no icon, and polygon bins build no tabs.
  const plateIcons =
    (p.label.mode ?? 'text') === 'socket' &&
    p.label.span !== true &&
    (p.compartments.labelIcons ?? []).some((icon) => icon !== null);
  const hasTabText =
    p.label.enabled &&
    !isPartialMask(p.cellMask) &&
    ((tabTexts ?? []).some((t) => t.trim().length > 0) || plateIcons);
  const hasCutoutText = (p.cutouts ?? []).some(hasCaption);
  // Wall surface text: polygon bins skip it, solid ones keep it (featuresStage).
  const hasWallText =
    !isPartialMask(p.cellMask) &&
    Object.values(p.surfaceText?.walls ?? {}).some(
      (t) => typeof t === 'string' && t.trim().length > 0
    );

  const hasFloorText =
    (p.surfaceText?.floorText ?? '').trim() !== '' &&
    floorTextHostBlock({
      ...p,
      style: p.style ?? 'standard',
      base: { solid: false, spacer: false, lightweight: false, ...p.base },
    }) === null;

  const zones = new Set<ColorZone>(['body']);
  // The Base zone paints FeatureTag.SOCKET, which only the socket branch of
  // `shellStage` stamps. A socketless base has none, so offering the zone would
  // show a control that changes nothing. Detachable feet need no extra term:
  // `hasDetachableFeet` refuses a socketless base, so a detachable bin always
  // passes this test already, and the zone paints its feet part.
  if (!isSocketlessBase(p.base.style)) zones.add('base');
  if (p.base.stackingLip) {
    const grid = p.featureColors?.lip ?? { corners: 1, bands: 1 };
    for (const cell of activeLipCells(grid)) zones.add(cell);
  }
  if (p.label.enabled) zones.add('labelTab');
  if (p.scoop.enabled) zones.add('scoop');
  // A capping lid needs a stacking lip to click into, a sliding lid its own
  // channel; `shouldGenerateLid` applies the same split. Without this guard the
  // panel would expose a Lid color row for a config the worker won't export.
  if (p.lid.enabled && (p.base.stackingLip || p.lid.attachment === 'slide')) {
    zones.add('lid');
    // The lid's lip zones exist only when there is a stack grid to paint. A
    // non-stackable lid has a flat top and `FeatureTag.LID_LIP` geometry is
    // never built, so offering the cells would be a control that changes
    // nothing — the same reasoning that gates `base` on a socketed base. A
    // `separateStackPlate` grid ships as its own solid and exports whole in the
    // lid colour, so its cells would be a control that changes nothing too.
    if (p.lid.stackableTop === true && p.lid.separateStackPlate !== true) {
      const grid = p.featureColors?.lidLip ?? { corners: 1, bands: 1 };
      for (const cell of activeLidLipCells(grid)) zones.add(cell);
    }
  }
  if (hasDividers) zones.add('dividers');
  if (
    hasTabText ||
    hasCutoutText ||
    hasWallText ||
    hasFloorText ||
    (zones.has('lid') && hasLidText(p))
  ) {
    zones.add('text');
  }
  // Accent bands are independent of every other feature — a positive-height
  // band recolors an end of the bin whether or not it has a lip or a socket.
  const topAccent = p.featureColors?.topAccent;
  if (topAccent && accentBandActive(topAccent)) zones.add('topAccent');
  const bottomAccent = p.featureColors?.bottomAccent;
  if (bottomAccent && accentBandActive(bottomAccent)) zones.add('bottomAccent');
  return zones;
}

export function resolveColorMapping(c: FeatureColorConfig): {
  colors: readonly string[];
  colorToIndex: ReadonlyMap<string, number>;
  defaultIndex: number;
} {
  // Normalize via `normalizeHex` before deduping so legacy/imported designs
  // with mixed-case or mixed-length hex (e.g. body `#FFF` vs text `#ffffff`)
  // collapse to a single material rather than spuriously splitting.
  // Lowercase 6-char hex is also the standard convention for `displaycolor`.
  const colorToIndex = new Map<string, number>();
  const colors: string[] = [];

  const bodyHex = normalizeHex(c.body);
  colorToIndex.set(bodyHex, 0);
  colors.push(bodyHex);

  for (const z of ZONE_ORDER) {
    if (z === 'body') continue;
    const hex = normalizeHex(getZoneColor(c, z));
    if (colorToIndex.has(hex)) continue;
    colorToIndex.set(hex, colors.length);
    colors.push(hex);
  }

  return { colors, colorToIndex, defaultIndex: 0 };
}
