import type { DesignRules, SettingShape } from '@/agent/changes/designChanges';
import { valueAt } from '@/agent/changes/settingsPatch';
import { err, isErr } from '@/core/result';
import { DEFAULT_FEATURE_COLOR_CONFIG } from '@/features/bin-designer/constants/defaults';
import { DESIGNER_CONSTRAINTS, fitsFootprint } from '@/features/bin-designer/constants/gridfinity';
import { migrateParams } from '@/features/bin-designer/constants/paramMigration';
import { migrateFeatureColors } from '@/features/bin-designer/constants/paramMigrationColors';
import type { LegacyFeatureColorInput } from '@/features/bin-designer/constants/paramMigrationColors';
import { withStoreSyncs } from '@/shared/utils/derivedParams';
import { withFloorBand } from '@/shared/utils/floorBand';
import { withSyncedWallDraft } from '@/shared/utils/wallDraft';
import type { BinParams } from '@/features/bin-designer/types';
import { TEXT_MAX_LENGTH } from '@/features/bin-designer/types/text';
import { validateCompartmentGrid } from '@/features/bin-designer/utils/compartments';
import { changeCompartments } from '@/features/bin-designer/utils/compartmentChange';
import { validateImportedBinParams } from '@/features/bin-designer/utils/importedParams';
import { withImportedTypes } from '@/features/bin-designer/utils/importedSettings';
import type { Translate } from '@/features/bin-designer/utils/importedParams';
import { paramsAfterSet, paramsWithStyle } from '@/features/bin-designer/utils/paramWrite';
import { withSwitchedFootWall } from '@/features/bin-designer/utils/footWall';
import { withTexturedThickness } from '@/features/bin-designer/utils/texturedThickness';
import { suggestSettings } from '@/features/bin-designer/utils/settingPaths';
import { kindProblem } from '@/features/bin-designer/utils/settingSchema';
import { toStorable } from '@/features/bin-designer/utils/storableParams';
import { regridCompartments } from '@/shared/utils/compartmentRemap';
import { binParamProblems } from '@/features/bin-designer/utils/validation';
import type {
  DesignProblems,
  DesignerValidationError,
} from '@/features/bin-designer/utils/validation';
import { cutoutWallHeightMm, maxCutoutTopOffsetMm } from '@/shared/utils/cutoutFill';
import { BIN_SCHEMA_KEYS } from '@/shared/schema/binSchemaKeys';
import { validateMask } from '@/shared/utils/cellMask';
import { sameJson } from '@/shared/utils/stableJson';
import {
  GRID_PITCH_MM_MAX,
  GRID_PITCH_MM_MIN,
  HEIGHT_UNIT_MM_MAX,
  HEIGHT_UNIT_MM_MIN,
} from '@/shared/utils/drawerOutline';

type Settings = Record<string, unknown>;
type Problem = { readonly path: string | null; readonly reason: string } | null;

const asParams = (settings: Settings): BinParams => settings as unknown as BinParams;

function widestOverhang(overhang: BinParams['overhang']): number {
  const { MAX_OVERHANG } = DESIGNER_CONSTRAINTS;
  if (!overhang) return MAX_OVERHANG;
  const { taper } = overhang;
  const flares = taper && taper.enabled !== false ? taper : null;
  const sides = (['left', 'right', 'front', 'back'] as const).map(
    (side) => overhang[side] - (flares?.[side] ?? 0)
  );
  return Math.max(MAX_OVERHANG, ...sides);
}

function badTexts(params: BinParams): string[] {
  const lists: readonly (readonly [string, unknown])[] = [
    ['compartments.compartmentTexts', params.compartments.compartmentTexts],
    ['label.rowTexts', params.label.rowTexts],
  ];
  const bad = lists.filter(
    ([, texts]) =>
      texts !== undefined &&
      (!Array.isArray(texts) ||
        texts.some((text) => typeof text !== 'string' || text.length > TEXT_MAX_LENGTH))
  );
  return bad.map(([path]) => path);
}

function* designProblems(params: BinParams, t: Translate): DesignProblems {
  const imported = validateImportedBinParams(params, t);
  if (!imported.valid) {
    yield err({ code: 'STRUCTURE', message: imported.errors.join(' ') });
    return;
  }
  yield* binParamProblems(params);
  const grid = params.compartments;
  if (validateCompartmentGrid(grid).length > 0) {
    yield err({
      code: 'COMPARTMENT_NOT_CONNECTED',
      field: 'compartments',
      message: 'Each compartment must be one connected group of cells.',
      reads: [grid.cols, grid.rows, grid.cells],
    });
  }
  if (params.cellMask && validateMask(params.cellMask) !== null) {
    yield err({
      code: 'MASK_NOT_CONNECTED',
      field: 'cellMask',
      message: 'The custom shape must be one connected outline.',
    });
  }
  for (const field of badTexts(params)) {
    yield err({
      code: 'TEXTS_INVALID',
      field,
      message: `This is a list of texts, each of at most ${TEXT_MAX_LENGTH} characters.`,
    });
  }
}

function isOldProblem(
  error: DesignerValidationError,
  after: BinParams,
  before: BinParams,
  t: Translate
): boolean {
  const { code, field } = error;
  if (field === undefined) return false;
  const readBy = (one: DesignerValidationError, params: BinParams): readonly unknown[] =>
    one.reads ?? [valueAt(params, field)];
  for (const { error: old } of designProblems(before, t)) {
    if (old.field === field && old.code === code) {
      return sameJson(readBy(old, before), readBy(error, after));
    }
  }
  return false;
}

function checkDesign(params: BinParams, t: Translate, before?: BinParams): Problem {
  for (const { error } of designProblems(params, t)) {
    if (before && isOldProblem(error, params, before, t)) continue;
    return { path: error.field ?? null, reason: error.message };
  }
  return null;
}

/** Whether the designer opens these settings from its storage, and from a link, which repairs them first. */
const opens = (settings: Settings): boolean =>
  toStorable(settings) !== null && toStorable(withImportedTypes(settings)) !== null;

/** The setting of a change that makes a valid design one that the designer does not open. */
function badChange(before: Settings, after: Settings): Problem {
  if (opens(after) || !opens(before)) return null;
  const isCause = (key: string): boolean =>
    after[key] !== before[key] && opens({ ...after, [key]: before[key] });
  return {
    path: Object.keys(after).find(isCause) ?? null,
    reason:
      'The designer does not take this value. The bin design schema gives its type and limits.',
  };
}

const within = (value: unknown, min: number, max: number, whole: boolean): boolean =>
  typeof value === 'number' &&
  Number.isFinite(value) &&
  value >= min &&
  value <= max &&
  (!whole || Number.isInteger(value));

const {
  MIN_SLOT_PITCH,
  MAX_SLOT_PITCH,
  MIN_HANDLE_COUNT,
  MAX_HANDLE_COUNT,
  MIN_SCOOP_RADIUS,
  MAX_SCOOP_HEIGHT,
} = DESIGNER_CONSTRAINTS;

// Numbers that the designer's controls bound but its checks do not. A slot
// pitch divides the bin's length, which the grid unit scales, so a tiny pitch
// or a huge unit would build billions of slots.
const RANGES: readonly (readonly [string, number, number, 'mm' | 'whole'])[] = [
  // The layout store's clamps, which the designer's controls share, not the sidebar's narrower range.
  ['gridUnitMm', GRID_PITCH_MM_MIN, GRID_PITCH_MM_MAX, 'mm'],
  ['gridUnitMmY', GRID_PITCH_MM_MIN, GRID_PITCH_MM_MAX, 'mm'],
  ['heightUnitMm', HEIGHT_UNIT_MM_MIN, HEIGHT_UNIT_MM_MAX, 'mm'],
  ['slotConfig.x.pitch', MIN_SLOT_PITCH, MAX_SLOT_PITCH, 'mm'],
  ['slotConfig.y.pitch', MIN_SLOT_PITCH, MAX_SLOT_PITCH, 'mm'],
  ['handles.count', MIN_HANDLE_COUNT, MAX_HANDLE_COUNT, 'whole'],
  ['scoop.autoMaxHeight', MIN_SCOOP_RADIUS, MAX_SCOOP_HEIGHT, 'mm'],
];

/**
 * The numbers that size what the write builds: the footprint, which a custom
 * shape is resized to, the height, which the cutout depths and the lid
 * follow, and the compartment grid. Checked before the write, so an untrusted
 * number never sizes an allocation.
 */
function checkLimits(params: BinParams): { path: string; reason: string } | null {
  const { MIN_DIMENSION, MAX_DIMENSION, MAX_HEIGHT, MAX_COMPARTMENT_GRID } = DESIGNER_CONSTRAINTS;
  for (const key of ['width', 'depth'] as const) {
    if (!within(params[key], MIN_DIMENSION, MAX_DIMENSION, false)) {
      return {
        path: key,
        reason: `${key} goes from ${MIN_DIMENSION} to ${MAX_DIMENSION} grid units.`,
      };
    }
  }
  if (!fitsFootprint(params.width, params.depth)) {
    return {
      path: 'width',
      reason: `width × depth is at most ${DESIGNER_CONSTRAINTS.MAX_FOOTPRINT} square grid units.`,
    };
  }
  // The least height depends on the base, which the designer's own checks know.
  if (!within(params.height, Number.MIN_VALUE, MAX_HEIGHT, false)) {
    return { path: 'height', reason: `height is above 0 and at most ${MAX_HEIGHT} height units.` };
  }
  for (const key of ['cols', 'rows'] as const) {
    if (!within(params.compartments[key], 1, MAX_COMPARTMENT_GRID, true)) {
      return {
        path: `compartments.${key}`,
        reason: `compartments.${key} is a whole number from 1 to ${MAX_COMPARTMENT_GRID}.`,
      };
    }
  }
  for (const [path, min, max, unit] of RANGES) {
    const value = valueAt(params, path);
    if (value !== undefined && !within(value, min, max, unit === 'whole')) {
      const range =
        unit === 'whole' ? `a whole number from ${min} to ${max}` : `from ${min} to ${max} mm`;
      return { path, reason: `${path} is ${range}.` };
    }
  }
  return null;
}

type DefName = keyof typeof BIN_SCHEMA_KEYS;
const SIDES = ['front', 'back', 'left', 'right'] as const;
const TEXT_STYLES = ['style', 'allWallsStyle', 'lidStyle', 'floorStyle', 'insideStyle'] as const;

/**
 * The type of each object setting that a change may set, by its path with `*`
 * for a list index, as the bin design schema has it. A path that is not here,
 * such as a map of colors, takes any key.
 */
export const OBJECT_DEFS: ReadonlyMap<string, DefName> = new Map<string, DefName>([
  ['base', 'BaseConfig'],
  ['base.trayBottom', 'TrayBottomConfig'],
  ['base.trayBottom.clickRails', 'SideFlags'],
  ['base.trayBottom.retentionMagnet', 'LidMagnetConfig'],
  ['compartments', 'CompartmentConfig'],
  ['compartments.stash.*', 'StashedCompartment'],
  ['scoop', 'ScoopConfig'],
  ['label', 'LabelTabConfig'],
  ['label.textStyle', 'TextStyleOverride'],
  ['label.textStyle.offset', 'TextOffset'],
  ['walls', 'WallConfig'],
  ...[...SIDES, 'interior'].map((side): [string, DefName] => [`walls.${side}`, 'WallCutout']),
  ['handles', 'HandleConfig'],
  ...SIDES.map((side): [string, DefName] => [`handles.${side}`, 'HandleSide']),
  ['slide', 'SlideConfig'],
  ['slotConfig', 'SlotConfig'],
  ['slotConfig.x', 'AxisSlotConfig'],
  ['slotConfig.y', 'AxisSlotConfig'],
  ['slotConfig.customGrid', 'CompartmentGrid'],
  ['dividerPieces', 'DividerPieceConfig'],
  ['cutoutConfig', 'CutoutConfig'],
  ['cutoutConfig.spacing', 'CutoutSpacing'],
  ['wallPattern', 'WallPatternConfig'],
  ['wallPattern.sides', 'WallPatternSides'],
  ['floorPattern', 'FloorPatternConfig'],
  ['floorTexture', 'TextureConfig'],
  ['wallTexture', 'WallTextureConfig'],
  ['wallTexture.sides', 'WallPatternSides'],
  ['splitConnectors', 'SplitConnectorConfig'],
  ['featureColors', 'FeatureColorConfig'],
  ['featureColors.lip', 'LipColorConfig'],
  ['featureColors.lidLip', 'LipColorConfig'],
  ['featureColors.topAccent', 'AccentBandConfig'],
  ['featureColors.bottomAccent', 'BottomAccentConfig'],
  ['textDefaults', 'TextStyleDefaults'],
  ['textDefaults.offset', 'TextOffset'],
  ['surfaceText', 'SurfaceTextConfig'],
  ...[...TEXT_STYLES, ...SIDES.map((side) => `wallStyles.${side}`)].flatMap(
    (style): [string, DefName][] => [
      [`surfaceText.${style}`, 'TextStyleOverride'],
      [`surfaceText.${style}.offset`, 'TextOffset'],
    ]
  ),
  ['lid', 'LidConfig'],
  ['lid.clickRails', 'SideFlags'],
  ['lid.retentionMagnet', 'LidMagnetConfig'],
  ['lid.tray', 'LidTrayConfig'],
  ['lid.grip', 'LidGripConfig'],
  ['lid.grip.sides', 'SideFlags'],
  ['lid.slide', 'LidSlideConfig'],
  ['lid.hinge', 'LidHingeConfig'],
  ['lid.texture', 'TextureConfig'],
  ['knifeRest', 'KnifeRestConfig'],
  ['wallLabelSlots', 'WallLabelSlotsConfig'],
  ['wallLabelSlots.sides', 'WallPatternSides'],
  ['overhang', 'OverhangConfig'],
  ['overhang.taper', 'WallTaperConfig'],
  ['overhang.taper.angleDeg', 'WallTaperSides'],
  ['slant', 'SlantConfig'],
  ['lowFront', 'LowFrontConfig'],
  ['lowFront.label', 'LowFrontLabelConfig'],
  ['pullTab', 'PullTabConfig'],
]);

/** The maps inside the object settings, whose keys are entries such as wall sides. */
export const OPEN_MAPS: ReadonlySet<string> = new Set([
  'featureColors.lip.cells',
  'featureColors.lidLip.cells',
  'surfaceText.walls',
  'surfaceText.wallStyles',
  'surfaceText.wallFaces',
]);

/** The lists inside the object settings. Each other key holds one plain value. */
export const LIST_FIELDS: ReadonlySet<string> = new Set([
  ...[
    'cells',
    'compartmentTexts',
    'labelPlateWidths',
    'labelIcons',
    'compartmentColors',
    'compartmentColorScopes',
    'floorRaises',
    'labelTabsOff',
    'drawnUnitCells',
    'stash',
    'backgroundIds',
  ].map((key) => `compartments.${key}`),
  'compartments.stash.*.cells',
  'slotConfig.customGrid.cells',
  'label.rowTexts',
  'pullTab.walls',
  'scoop.sides',
]);

// Lists that other checks own: the cutout editor's lid cutouts, and the divider
// overrides that the panel builds. A whole lid or grid may carry them as they are.
const OWNED: ReadonlySet<string> = new Set(['lid.cutouts', 'compartments.dividerOverrides']);

/** The keys that take null, by object type, sorted. A key of any other object takes none. */
const NULLABLE: Partial<Readonly<Record<DefName, readonly string[]>>> = {
  HandleSide: ['cornerRadius', 'height', 'width'],
  LidGripConfig: ['heightMm'],
  WallConfig: ['cornerRadiusBottom', 'cornerRadiusTop'],
  WallCutout: ['cornerRadiusBottom', 'cornerRadiusTop', 'depthMm', 'widthMm'],
};

/** Object settings that also take one plain value, such as a single lip color. */
export const OR_VALUE: ReadonlySet<string> = new Set(['featureColors.lip', 'featureColors.lidLip']);

function shapeOf(path: string): SettingShape | null {
  const at = path.replace(/\.\d+(?=\.|$)/g, '.*');
  const def = OBJECT_DEFS.get(at);
  if (def !== undefined) {
    const nullable = NULLABLE[def] ?? [];
    return { kind: 'object', keys: BIN_SCHEMA_KEYS[def], nullable, orValue: OR_VALUE.has(at) };
  }
  if (LIST_FIELDS.has(at)) return { kind: 'list' };
  if (OWNED.has(at)) return null;
  const parent = at.slice(0, Math.max(0, at.lastIndexOf('.')));
  if (at.endsWith('.*')) return LIST_FIELDS.has(parent) ? { kind: 'value' } : null;
  return OBJECT_DEFS.has(parent) && !OPEN_MAPS.has(at) ? { kind: 'value' } : null;
}

/** A new number of columns or rows builds a fresh grid, as the grid buttons do. */
function withGrid(params: BinParams, patch: Partial<BinParams>): Partial<BinParams> {
  const next = patch.compartments;
  const now = params.compartments;
  if (next === undefined || (next.cols === now.cols && next.rows === now.rows)) return patch;
  // The write runs only after checkLimits, but a grid out of range must never build here either.
  const max = DESIGNER_CONSTRAINTS.MAX_COMPARTMENT_GRID;
  if (!within(next.cols, 1, max, true) || !within(next.rows, 1, max, true)) {
    throw new RangeError('The compartment grid is out of range.');
  }
  // One entry of a list by its index counts by the old ids, so it stays out, and
  // the write's check refuses it with a later call.
  const old = { cols: now.cols, rows: now.rows, cells: now.cells };
  const { compartments } = regridCompartments(
    { ...next, ...old, compartmentTexts: now.compartmentTexts },
    next.cols,
    next.rows
  );
  return { ...patch, compartments };
}

/** The paths that name the cutout fill. */
export const FILL_PATHS: ReadonlySet<string> = new Set(['cutoutConfig', 'cutoutConfig.topOffset']);

/**
 * The fill that a change names, kept over the fill that a new size holds, in
 * the range of the fill control. The control writes `topOffset` with
 * `updateCutoutConfig`, which holds no fill, so a size change and then a fill
 * change end with the fill as set. A whole `cutoutConfig` names the fill only
 * when it moves it.
 */
function namedFill(
  base: BinParams,
  set: BinParams,
  patch: Settings,
  named: readonly string[]
): number | null {
  const fill = (patch.cutoutConfig as Partial<BinParams['cutoutConfig']> | undefined)?.topOffset;
  if (typeof fill !== 'number') return null;
  const names =
    named.includes('cutoutConfig.topOffset') ||
    (named.includes('cutoutConfig') && fill !== base.cutoutConfig.topOffset);
  if (!names) return null;
  return Math.min(Math.max(0, fill), maxCutoutTopOffsetMm(cutoutWallHeightMm(set)));
}

/** Each lip that a change gives one color, as the grid that the designer stores for it. */
function withLipGrids(params: BinParams): BinParams {
  const colors: LegacyFeatureColorInput = params.featureColors;
  if (typeof colors.lip !== 'string' && typeof colors.lidLip !== 'string') return params;
  const stored = migrateFeatureColors(colors, 0);
  return {
    ...params,
    featureColors: {
      ...params.featureColors,
      ...(typeof colors.lip === 'string' && { lip: stored.lip }),
      ...(typeof colors.lidLip === 'string' && { lidLip: stored.lidLip }),
    },
  };
}

/** The height that the migration gives a band without one, for a bin with no level floor to end at. */
function withBandHeight(params: BinParams): BinParams {
  const band = params.featureColors.bottomAccent;
  if (band?.heightMode !== 'floor' || Number.isFinite(band.heightMm)) return params;
  const { heightMm } = DEFAULT_FEATURE_COLOR_CONFIG.topAccent;
  return {
    ...params,
    featureColors: { ...params.featureColors, bottomAccent: { ...band, heightMm } },
  };
}

/** A new style through the style picker's own switch, which sets base.solid with it. */
function withStyleSwitch(before: BinParams, after: BinParams): BinParams {
  return after.style === before.style
    ? after
    : paramsWithStyle({ ...after, style: before.style }, after.style);
}

/**
 * A switch to the underside relief through the mode picker's own switch, which
 * sets the foot wall with it. The migration drops the wall of the other mode, so
 * a change that names one there is refused.
 */
function withFootWallSwitch(before: BinParams, after: BinParams): BinParams {
  if (after.base.lightweightMode !== 'underside') return after;
  const base = withSwitchedFootWall(before.base, after.base);
  return base === after.base ? after : { ...after, base };
}

/**
 * The bin designer's own rules for a design change: its migration, its
 * checks with the limits that cloud sync holds, and its write with the
 * syncs that every store write runs. The app and the answer eval share them.
 */
export function designRules(options: {
  readonly defaults: () => Settings;
  /** Words the designer's errors in English, which the model reads. */
  readonly t: Translate;
}): DesignRules {
  return {
    migrate: (params, before = {}) =>
      migrateParams(params, {
        maxOverhang: widestOverhang(asParams(before).overhang),
      }) as unknown as Settings,
    derive: (params, before) =>
      withFootWallSwitch(
        asParams(before),
        withLipGrids(withFloorBand(withBandHeight(withSyncedWallDraft(asParams(params)))))
      ) as unknown as Settings,
    controls: (before, after, named) =>
      withFootWallSwitch(
        asParams(before),
        withTexturedThickness(
          asParams(before),
          withStyleSwitch(asParams(before), asParams(after)),
          named
        )
      ) as unknown as Settings,
    check: (params, before) =>
      checkDesign(asParams(params), options.t, before && asParams(before)) ??
      (before ? badChange(before, params) : null),
    defaults: options.defaults,
    limits: (params) => checkLimits(asParams(params)),
    shape: shapeOf,
    kindProblem,
    suggest: suggestSettings,
    compartments: (before, params, request) => {
      const made = changeCompartments(asParams(before), asParams(params), request);
      return isErr(made) ? { ok: false, ...made.error } : { ok: true, ...made.value };
    },
    write: (params, patch, named = []) => {
      const base = asParams(params);
      const merged = paramsAfterSet(base, withGrid(base, patch));
      const set = withStyleSwitch(base, merged);
      const fill = namedFill(base, set, patch, named);
      const written =
        fill === null ? set : { ...set, cutoutConfig: { ...set.cutoutConfig, topOffset: fill } };
      return withStoreSyncs(written) as unknown as Settings;
    },
  };
}
