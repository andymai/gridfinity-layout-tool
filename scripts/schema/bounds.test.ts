/**
 * Constants-derived bounds: every numeric limit and enum in the shipped
 * schemas that claims to mirror a source constant must still equal it.
 *
 * Schema authors record provenance with an `x-constant` annotation next to the
 * bound, e.g. `{"maximum": 50, "x-constant": {"maximum": "CONSTRAINTS.GRID_MAX"}}`.
 * ajv treats the keyword as an inert annotation; this test is what gives it
 * meaning. Without it a constant could be retuned and leave a stale number in
 * both the schema and the constraints appendix generated from it.
 */

import { describe, expect, it } from 'vitest';
import { CONSTRAINTS } from '@/core/constants';
import {
  MOUNT_MAGNET_MAX_DEPTH_MM,
  MOUNT_MAGNET_MAX_DIAMETER_MM,
  MOUNT_MAGNET_MIN_DEPTH_MM,
  MOUNT_MAGNET_MIN_DIAMETER_MM,
  MOUNT_MAGNETS_PER_PIECE_MAX,
  MOUNT_MAGNETS_PER_PIECE_MIN,
  SCREWS_PER_PIECE_MAX,
  SCREWS_PER_PIECE_MIN,
  SCREW_EDGE_INSET_CELLS_MAX,
  SCREW_EDGE_INSET_CELLS_MIN,
  SCREW_COUNTERBORE_MAX_DEPTH_MM,
  SCREW_HEAD_MAX_DIAMETER_MM,
  SCREW_HEAD_MIN_DIAMETER_MM,
  SCREW_HOLE_MAX_DIAMETER_MM,
  SCREW_HOLE_MIN_DIAMETER_MM,
  SOLID_FLOOR_MAX_MM,
  SOLID_FLOOR_MIN_MM,
} from '@/core/baseplateDefaults';
import {
  STACK_PRINT_DEFAULT_COPIES,
  STACK_PRINT_DEFAULT_GAP_MM,
  STACK_PRINT_MAX_COPIES,
  STACK_PRINT_MAX_GAP_MM,
  STACK_PRINT_MIN_COPIES,
  STACK_PRINT_MIN_GAP_MM,
  SLANT_MAX_DEG,
  SLANT_SIDES,
  WALL_TAPER_PROFILES,
} from '@/core/types';
import { MAGNET_CLEARANCE_MAX_MM } from '@/core/baseplateDefaults';
import { DESIGNER_CONSTRAINTS } from '@/features/bin-designer/constants/gridfinity';
import {
  LOW_FRONT_MAX_ANGLE_DEG,
  LOW_FRONT_MAX_HEIGHT_MM,
  LOW_FRONT_MIN_ANGLE_DEG,
  LOW_FRONT_LABEL_PLATES,
  LOW_FRONT_MIN_HEIGHT_MM,
  LOW_FRONT_SIDES,
} from '@/features/bin-designer/types/lowFront';
import {
  DRIVE_SIZES,
  DRIVE_SOCKET_LENGTHS,
  TOOL_FAMILY_IDS,
  TOOL_SET_LIMITS,
  TOOL_SET_STYLES,
  TOOL_UNITS,
} from '@/features/bin-designer/types/toolSet';
import { BASEPLATE_CONNECTOR_STYLES } from '@/shared/types/bin';
import {
  LABEL_PLATE_ICONS,
  LABEL_PLATE_WIDTHS_U,
  LABEL_SOCKET_STYLES,
  LABEL_PLATE_FIT_OFFSET_MAX,
  LABEL_PLATE_FIT_OFFSET_MIN,
} from '@/shared/constants/labelPlates';
import {
  DEFAULT_DETACHABLE_PIN_DIAMETER_MM,
  DEFAULT_FOOT_WALL_MM,
  DETACHABLE_PIN_DIAMETERS_MM,
  FEET_MODES,
  FOOT_LATTICES,
  FOOT_WALL_MAX_MM,
  FOOT_WALL_MIN_MM,
  LIGHTWEIGHT_MODES,
  LIP_TIP_STYLES,
  BIN_STYLES,
} from '@/features/bin-designer/types/base';
import { MAX_MASK_DIMENSION } from '@/shared/utils/cellMask';
import { MAX_CUTOUT_CORNER_RADIUS } from '@/shared/utils/wallCutoutPosition';
import { SCOOP_SIDES } from '@/shared/utils/scoopCalculations';
import { PULL_TAB_WALLS } from '@/shared/utils/pullTabPlan';
import { PULL_TAB_CENTER_AXES } from '@/shared/utils/pullTabCenterPlan';
import {
  CROSS_DIVIDER_STYLES,
  PARTIAL_DIVIDER_STYLES,
  SLOT_LAYOUTS,
} from '@/features/bin-designer/types/dividers';
import { FLOOR_PATTERN_TYPES } from '@/features/bin-designer/types/floor';
import { TEXTURE_PATTERNS } from '@/features/bin-designer/types/texture';
import { SLIDE_CONSTRAINTS, SLIDE_RAIL_MOUNTS } from '@/features/bin-designer/types/slide';
import {
  CUTOUT_ARRAY_MODES,
  CUTOUT_OPEN_SIDES,
  MIN_OPEN_SIDE_WIDTH_MM,
  CUTOUT_LABEL_MODES,
  GROUP_OPS,
  DEFAULT_CUTOUT_CLEARANCE,
  DEFAULT_POLYGON_SIDES,
  DEFAULT_TRAPEZOID_TAPER,
  MAX_ARRAY_COUNT,
  MAX_ARRAY_INSTANCES,
  MAX_CUTOUT_CHAMFER,
  MAX_CUTOUT_CLEARANCE,
  MAX_CUTOUT_FLOOR_MM,
  MAX_CUTOUT_HOLES,
  MAX_CUTOUT_LEAN_DEG,
  MAX_SPLIT_POINT_MM,
  MAX_GROUP_NAME_LENGTH,
  MAX_LIBRARY_ITEM_ID_LENGTH,
  MAX_PARENT_GROUPS,
  MAX_POLYGON_SIDES,
  MAX_TRAPEZOID_TAPER,
  MIN_POLYGON_SIDES,
  STORED_CUTOUT_DEPTH_MODES,
  CUTOUT_ENTRY_PROFILES,
  CUTOUT_FINGER_BOTTOMS,
  CUTOUT_SPACING_EDGES,
  MIN_CUTOUT_GAP_MM,
  MAX_CUTOUT_GAP_MM,
  SPLIT_DEPTH_MODES,
} from '@/features/bin-designer/types/cutout';
import {
  ACCENT_BAND_DEFAULT_MM,
  ACCENT_BAND_MIN_MM,
  LIP_AXIS_COUNTS,
  LIP_CELL_ZONES,
} from '@/features/bin-designer/types/featureColors';
import {
  LID_GRIP_MODES,
  LID_HINGE_CATCHES,
  LID_SLIDE_PLACEMENTS,
  LID_SLIDE_PULLS,
  LID_CLICK_RAIL_COVERAGE_MAX,
  LID_CLICK_RAIL_COVERAGE_MIN,
  LID_EXTRA_HEIGHT_MAX_MM,
  LID_EXTRA_HEIGHT_MIN_MM,
  LID_HEIGHT_UNITS_MAX,
  LID_HEIGHT_UNITS_MIN,
  LID_MAGNET_DEPTH_MAX_MM,
  LID_MAGNET_DEPTH_MIN_MM,
  LID_MAGNET_DIAMETER_MAX_MM,
  LID_MAGNET_DIAMETER_MIN_MM,
  LID_MAGNET_EDGE_COUNT_MAX,
  LID_MAGNET_EDGE_COUNT_MIN,
  LID_GRIP_COVERAGE_MAX,
  LID_GRIP_COVERAGE_MIN,
  LID_GRIP_HEIGHT_MAX_MM,
  LID_GRIP_HEIGHT_MIN_MM,
  LID_HINGE_FIT_MAX_MM,
  LID_HINGE_FIT_MIN_MM,
  LID_SLIDE_CLEARANCE_MAX_MM,
  LID_SLIDE_CLEARANCE_MIN_MM,
  LID_TRAY_DEPTH_MAX_MM,
  LID_TRAY_DEPTH_MIN_MM,
  LID_TRAY_WALL_MAX_MM,
  LID_TRAY_WALL_MIN_MM,
  LID_TOP_THICKNESS_MAX_MM,
  LID_TOP_THICKNESS_MIN_MM,
  LID_MATE_CLEARANCE_MAX_MM,
  LID_MATE_CLEARANCE_MIN_MM,
  MAX_LID_CUTOUTS,
  TRAY_ATTACHMENTS,
} from '@/features/bin-designer/types/lid';
import { MAX_RAISED_SHAPES } from '@/features/bin-designer/types/raisedShape';
import { LABEL_LIST_MAX_LINES, LABEL_LIST_MAX_TEXTS } from '@/shared/utils/labelList';
import {
  KNIFE_REST_DEFAULT_GAP_MM,
  KNIFE_REST_MAX_DEPTH_U,
  KNIFE_REST_MAX_GAP_MM,
  KNIFE_REST_MAX_GROOVE_DEPTH_MM,
  KNIFE_REST_MIN_DEPTH_U,
  KNIFE_REST_MIN_GROOVE_DEPTH_MM,
} from '@/features/bin-designer/types/knifeBlock';
import {
  MAX_TEXT_DRAFT_DEG,
  MIN_TEXT_DRAFT_DEG,
  TEXT_ANCHORS,
  TEXT_CASES,
  TEXT_CUT_PROFILES,
  TEXT_FONT_FAMILIES,
  TEXT_MAX_LENGTH,
  TEXT_QUARTER_TURNS,
  WALL_TEXT_ALIGNS,
  WALL_TEXT_FACES,
} from '@/features/bin-designer/types/text';
import {
  DEFAULT_PATTERN_SCALE,
  MAX_WALL_LABEL_SLOT_PITCH_CELLS,
  PATTERN_WEB_THICKNESS_MAX,
  PATTERN_WEB_THICKNESS_MIN,
  WALL_PATTERN_TYPES,
} from '@/features/bin-designer/types/walls';
import { MAX_COMPARTMENT_FLOOR_RAISE_MM } from '@/features/bin-designer/types/compartments';
import {
  MAX_LIBRARY_ITEMS,
  MAX_LIBRARY_NAME_LENGTH,
} from '@/features/bin-designer/library/libraryTypes';
import { isRecord, loadSchemas, walkSubschemas } from './loadSchemas';

/**
 * Namespaces an `x-constant` path may name. A dotted path resolves into the
 * object; a bare name resolves to a top-level entry here.
 */
const SOURCES: Record<string, unknown> = {
  MAGNET_CLEARANCE_MAX_MM,
  CONSTRAINTS,
  DRIVE_SIZES,
  DRIVE_SOCKET_LENGTHS,
  TOOL_FAMILY_IDS,
  TOOL_SET_LIMITS,
  TOOL_SET_STYLES,
  TOOL_UNITS,
  DESIGNER_CONSTRAINTS,
  BASEPLATE_CONNECTOR_STYLES,
  BIN_STYLES,
  CROSS_DIVIDER_STYLES,
  CUTOUT_ARRAY_MODES,
  CUTOUT_OPEN_SIDES,
  MIN_OPEN_SIDE_WIDTH_MM,
  CUTOUT_LABEL_MODES,
  STORED_CUTOUT_DEPTH_MODES,
  CUTOUT_ENTRY_PROFILES,
  CUTOUT_FINGER_BOTTOMS,
  CUTOUT_SPACING_EDGES,
  MIN_CUTOUT_GAP_MM,
  MAX_CUTOUT_GAP_MM,
  SPLIT_DEPTH_MODES,
  FEET_MODES,
  FLOOR_PATTERN_TYPES,
  TEXTURE_PATTERNS,
  FOOT_LATTICES,
  GROUP_OPS,
  LABEL_PLATE_ICONS,
  LABEL_PLATE_WIDTHS_U,
  LABEL_SOCKET_STYLES,
  LID_GRIP_MODES,
  LID_HINGE_CATCHES,
  LID_SLIDE_PLACEMENTS,
  LID_SLIDE_PULLS,
  LIGHTWEIGHT_MODES,
  TRAY_ATTACHMENTS,
  LIP_AXIS_COUNTS,
  LIP_CELL_ZONES,
  LIP_TIP_STYLES,
  SCOOP_SIDES,
  PULL_TAB_WALLS,
  PULL_TAB_CENTER_AXES,
  SLANT_SIDES,
  SLANT_MAX_DEG,
  LOW_FRONT_LABEL_PLATES,
  LOW_FRONT_SIDES,
  LOW_FRONT_MIN_HEIGHT_MM,
  LOW_FRONT_MAX_HEIGHT_MM,
  LOW_FRONT_MIN_ANGLE_DEG,
  LOW_FRONT_MAX_ANGLE_DEG,
  WALL_TAPER_PROFILES,
  PARTIAL_DIVIDER_STYLES,
  SLIDE_CONSTRAINTS,
  SLIDE_RAIL_MOUNTS,
  SLOT_LAYOUTS,
  TEXT_ANCHORS,
  TEXT_CASES,
  TEXT_CUT_PROFILES,
  TEXT_FONT_FAMILIES,
  TEXT_MAX_LENGTH,
  TEXT_QUARTER_TURNS,
  WALL_TEXT_ALIGNS,
  WALL_TEXT_FACES,
  WALL_PATTERN_TYPES,
  ACCENT_BAND_DEFAULT_MM,
  ACCENT_BAND_MIN_MM,
  DEFAULT_CUTOUT_CLEARANCE,
  DEFAULT_DETACHABLE_PIN_DIAMETER_MM,
  DEFAULT_FOOT_WALL_MM,
  FOOT_WALL_MIN_MM,
  FOOT_WALL_MAX_MM,
  DEFAULT_PATTERN_SCALE,
  MAX_WALL_LABEL_SLOT_PITCH_CELLS,
  MAX_COMPARTMENT_FLOOR_RAISE_MM,
  PATTERN_WEB_THICKNESS_MAX,
  PATTERN_WEB_THICKNESS_MIN,
  DEFAULT_POLYGON_SIDES,
  DEFAULT_TRAPEZOID_TAPER,
  MAX_CUTOUT_HOLES,
  DETACHABLE_PIN_DIAMETERS_MM,
  KNIFE_REST_DEFAULT_GAP_MM,
  KNIFE_REST_MAX_DEPTH_U,
  KNIFE_REST_MAX_GAP_MM,
  KNIFE_REST_MAX_GROOVE_DEPTH_MM,
  KNIFE_REST_MIN_DEPTH_U,
  KNIFE_REST_MIN_GROOVE_DEPTH_MM,
  LID_CLICK_RAIL_COVERAGE_MAX,
  LID_CLICK_RAIL_COVERAGE_MIN,
  LID_EXTRA_HEIGHT_MAX_MM,
  LID_EXTRA_HEIGHT_MIN_MM,
  LID_HEIGHT_UNITS_MAX,
  LID_HEIGHT_UNITS_MIN,
  LID_MAGNET_DEPTH_MAX_MM,
  LID_MAGNET_DEPTH_MIN_MM,
  LID_MAGNET_DIAMETER_MAX_MM,
  LID_MAGNET_DIAMETER_MIN_MM,
  LID_MAGNET_EDGE_COUNT_MAX,
  LID_MAGNET_EDGE_COUNT_MIN,
  LABEL_PLATE_FIT_OFFSET_MAX,
  LABEL_PLATE_FIT_OFFSET_MIN,
  LID_GRIP_COVERAGE_MAX,
  LID_GRIP_COVERAGE_MIN,
  LID_GRIP_HEIGHT_MAX_MM,
  LID_GRIP_HEIGHT_MIN_MM,
  LID_HINGE_FIT_MAX_MM,
  LID_HINGE_FIT_MIN_MM,
  LID_SLIDE_CLEARANCE_MAX_MM,
  LID_SLIDE_CLEARANCE_MIN_MM,
  LID_TRAY_DEPTH_MAX_MM,
  LID_TRAY_DEPTH_MIN_MM,
  LID_TRAY_WALL_MAX_MM,
  LID_TRAY_WALL_MIN_MM,
  LID_TOP_THICKNESS_MAX_MM,
  LID_TOP_THICKNESS_MIN_MM,
  LID_MATE_CLEARANCE_MAX_MM,
  LID_MATE_CLEARANCE_MIN_MM,
  MAX_ARRAY_COUNT,
  MAX_ARRAY_INSTANCES,
  MAX_GROUP_NAME_LENGTH,
  MAX_LIBRARY_ITEM_ID_LENGTH,
  MAX_LIBRARY_ITEMS,
  MAX_LIBRARY_NAME_LENGTH,
  MAX_PARENT_GROUPS,
  MAX_CUTOUT_CHAMFER,
  MAX_CUTOUT_CLEARANCE,
  MAX_CUTOUT_FLOOR_MM,
  MAX_CUTOUT_LEAN_DEG,
  MAX_SPLIT_POINT_MM,
  MAX_LID_CUTOUTS,
  MAX_RAISED_SHAPES,
  LABEL_LIST_MAX_LINES,
  LABEL_LIST_MAX_TEXTS,
  MAX_CUTOUT_CORNER_RADIUS,
  MAX_MASK_DIMENSION,
  MAX_POLYGON_SIDES,
  MAX_TRAPEZOID_TAPER,
  MIN_POLYGON_SIDES,
  MAX_TEXT_DRAFT_DEG,
  MIN_TEXT_DRAFT_DEG,
  MOUNT_MAGNET_MAX_DEPTH_MM,
  MOUNT_MAGNET_MAX_DIAMETER_MM,
  MOUNT_MAGNET_MIN_DEPTH_MM,
  MOUNT_MAGNET_MIN_DIAMETER_MM,
  MOUNT_MAGNETS_PER_PIECE_MAX,
  MOUNT_MAGNETS_PER_PIECE_MIN,
  SCREWS_PER_PIECE_MAX,
  SCREWS_PER_PIECE_MIN,
  SCREW_EDGE_INSET_CELLS_MAX,
  SCREW_EDGE_INSET_CELLS_MIN,
  SCREW_COUNTERBORE_MAX_DEPTH_MM,
  SCREW_HEAD_MAX_DIAMETER_MM,
  SCREW_HEAD_MIN_DIAMETER_MM,
  SCREW_HOLE_MAX_DIAMETER_MM,
  SCREW_HOLE_MIN_DIAMETER_MM,
  SOLID_FLOOR_MAX_MM,
  SOLID_FLOOR_MIN_MM,
  STACK_PRINT_DEFAULT_COPIES,
  STACK_PRINT_DEFAULT_GAP_MM,
  STACK_PRINT_MAX_COPIES,
  STACK_PRINT_MAX_GAP_MM,
  STACK_PRINT_MIN_COPIES,
  STACK_PRINT_MIN_GAP_MM,
};

const NOT_FOUND = Symbol('not-found');

function resolve(path: string): unknown {
  const [head, ...rest] = path.split('.');
  let current: unknown = SOURCES[head];
  if (current === undefined) return NOT_FOUND;
  for (const segment of rest) {
    if (!isRecord(current) || !(segment in current)) return NOT_FOUND;
    current = current[segment];
  }
  return current;
}

interface Annotation {
  readonly file: string;
  readonly pointer: string;
  readonly keyword: string;
  readonly path: string;
  readonly actual: unknown;
}

function collectAnnotations(): Annotation[] {
  const out: Annotation[] = [];
  for (const [file, doc] of Object.entries(loadSchemas())) {
    for (const { pointer, schema } of walkSubschemas(doc)) {
      const annotation = schema['x-constant'];
      if (!isRecord(annotation)) continue;
      for (const [keyword, path] of Object.entries(annotation)) {
        out.push({ file, pointer, keyword, path: String(path), actual: schema[keyword] });
      }
    }
  }
  return out;
}

const annotations = collectAnnotations();

/**
 * Ratchet floor on annotation coverage. Raise it when annotations are added;
 * a drop means someone deleted provenance rather than a bound legitimately
 * becoming hand-picked, which is the erosion this guards against.
 */
const MIN_ANNOTATED_BOUNDS = 317;

describe('x-constant annotations', () => {
  it('finds annotations to check', () => {
    expect(annotations.length).toBeGreaterThanOrEqual(MIN_ANNOTATED_BOUNDS);
  });

  it.each(annotations.map((a) => [`${a.file}${a.pointer}/${a.keyword} -> ${a.path}`, a] as const))(
    '%s',
    (_label, annotation) => {
      const expected = resolve(annotation.path);
      expect(
        expected,
        `x-constant names "${annotation.path}", which does not resolve. Add it to SOURCES in this test, or fix the path.`
      ).not.toBe(NOT_FOUND);
      expect(
        annotation.actual,
        `${annotation.file}${annotation.pointer} declares ${annotation.keyword} = ${JSON.stringify(annotation.actual)} but ${annotation.path} is ${JSON.stringify(expected)}`
      ).toEqual(expected);
    }
  );

  it('annotates only keywords the subschema actually sets', () => {
    const dangling = annotations.filter((a) => a.actual === undefined);
    expect(
      dangling.map((a) => `${a.file}${a.pointer}/${a.keyword}`),
      'x-constant names a keyword the subschema does not set'
    ).toEqual([]);
  });
});
