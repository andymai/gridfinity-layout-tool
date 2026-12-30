/**
 * Zod Schemas for Command Payload Validation
 *
 * Maps each command type to a Zod schema that validates the payload shape
 * and basic bounds. Uses constraints from core constants for consistency.
 *
 * These schemas validate structure and ranges — business rules (e.g., collision
 * detection, layer existence) are handled by command handlers.
 */

import * as z from 'zod';
import { WALL_TAPER_PROFILES } from '@/core/types';
import type {
  Bin,
  OverhangConfig,
  StoredBaseplateParams,
  WallTaperConfig,
  WallTaperSides,
} from '@/core/types';
import { DESIGNER_CONSTRAINTS } from '@/shared/constants/bin';
import { CONSTRAINTS } from '@/core/constants';
import { binItemsSchema } from './binItems';
import { binCellMaskSchema } from './binCellMask';
import {
  CORNER_RADIUS_MAX_MM,
  SOLID_FLOOR_MIN_MM,
  SOLID_FLOOR_MAX_MM,
  SCREW_HOLE_MIN_DIAMETER_MM,
  SCREW_HOLE_MAX_DIAMETER_MM,
  SCREW_HEAD_MIN_DIAMETER_MM,
  SCREW_HEAD_MAX_DIAMETER_MM,
  SCREW_COUNTERBORE_MAX_DEPTH_MM,
  SCREWS_PER_PIECE_MIN,
  SCREWS_PER_PIECE_MAX,
  SCREW_EDGE_INSET_CELLS_MIN,
  SCREW_EDGE_INSET_CELLS_MAX,
  MOUNT_MAGNET_MIN_DIAMETER_MM,
  MOUNT_MAGNET_MAX_DIAMETER_MM,
  MOUNT_MAGNET_MIN_DEPTH_MM,
  MOUNT_MAGNET_MAX_DEPTH_MM,
  MOUNT_MAGNETS_PER_PIECE_MIN,
  MOUNT_MAGNETS_PER_PIECE_MAX,
} from '@/core/baseplateDefaults';
import {
  STACK_PRINT_MIN_GAP_MM,
  STACK_PRINT_MAX_GAP_MM,
  STACK_PRINT_MIN_COPIES,
  STACK_PRINT_MAX_COPIES,
} from '@/core/types';
import { BASEPLATE_CONNECTOR_STYLES } from '@/shared/types/bin';
import { CONNECTOR_FIT_OFFSET_MAX, CONNECTOR_FIT_OFFSET_MIN } from '@/shared/constants/connectors';
import { GRID_PITCH_MM_MAX } from '@/shared/utils/drawerOutline';
import type { CommandType } from '../commands';
import {
  libraryCreateEntrySchema,
  libraryDeleteEntrySchema,
  libraryDuplicateEntrySchema,
  librarySwitchActiveSchema,
  libraryUpdateEntrySchema,
  librarySetAuthorNameSchema,
  librarySetCloudShareSchema,
  libraryClearCloudShareSchema,
  libraryRenameEntrySchema,
  libraryImportLayoutSchema,
} from './librarySchemas';
import { designerSaveSchema } from './designerSchemas';
import { drawerOutlineSchema } from './outlineSchema';
import { slantSchema } from './slant';
import { changeSetSchema } from '../changeSet/schema';
import { MAGNET_CLEARANCE_MAX_MM } from '@/core/baseplateDefaults';
/** Branded string IDs are strings at runtime */
const binIdSchema = z.string().min(1);
const layerIdSchema = z.string().min(1);
const categoryIdSchema = z.string().min(1);

/** Grid coordinate (>= 0, supports half-bin 0.5 increments) */
const gridCoord = z.number().min(0);

/** Grid dimension (> 0, supports half-bin 0.5 increments) */
const gridDim = z.number().gt(0).max(CONSTRAINTS.GRID_MAX);

const heightDim = z
  .number()
  .min(CONSTRAINTS.MIN_STORED_BIN_HEIGHT)
  .max(CONSTRAINTS.MAX_STORED_BIN_HEIGHT);

/** Drawer dimension (grid units, 0.5-50) */
const drawerDim = z.number().min(CONSTRAINTS.GRID_MIN).max(CONSTRAINTS.GRID_MAX);

/** Label string (max 24 chars) */
const labelStr = z.string().max(CONSTRAINTS.LABEL_MAX_LENGTH);

/** Notes string (max 256 chars) */
const notesStr = z.string().max(CONSTRAINTS.NOTES_MAX_LENGTH);

/** Name string (max 64 chars, non-empty) */
const nameStr = z.string().min(1).max(CONSTRAINTS.NAME_MAX_LENGTH);

/** Hex color string (#RRGGBB format) */
const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/);

/** Positive number (for mm values) */
const positiveMm = z.number().gt(0);

const fractionalEdge = z.enum(['start', 'end']);

const draftAngle = z
  .number()
  .min(DESIGNER_CONSTRAINTS.MIN_DRAFT_ANGLE)
  .max(DESIGNER_CONSTRAINTS.MAX_DRAFT_ANGLE);
const sidesOf = <T extends z.ZodType>(side: T): Record<keyof WallTaperSides, T> => ({
  left: side,
  right: side,
  front: side,
  back: side,
});

const binFields = {
  layerId: layerIdSchema,
  x: gridCoord,
  y: gridCoord,
  width: gridDim,
  depth: gridDim,
  height: heightDim,
  clearanceHeight: z.number().min(0),
  category: categoryIdSchema,
  label: labelStr,
  notes: notesStr,
  customProperties: z.record(z.string(), z.string()),
  items: binItemsSchema,
  linkedDesignId: z.string(),
  extendToMargin: z.boolean(),
  marginTaper: z.object({
    profile: z.enum(WALL_TAPER_PROFILES),
    bandHeight: z.number().min(0),
    enabled: z.boolean().optional(),
    flare: z.number().min(0).optional(),
    angleDeg: draftAngle.optional(),
  } satisfies Record<keyof NonNullable<Bin['marginTaper']>, z.ZodType>),
  overhang: z.object({
    enabled: z.boolean().optional(),
    ...sidesOf(z.number().min(0)),
    feet: z.boolean().optional(),
    taper: z
      .object({
        enabled: z.boolean().optional(),
        profile: z.enum(WALL_TAPER_PROFILES),
        bandHeight: z.number().min(0),
        ...sidesOf(z.number().min(0)),
        angleDeg: z.object(sidesOf(draftAngle)).optional(),
      } satisfies Record<keyof WallTaperConfig, z.ZodType>)
      .optional(),
    customShape: z.boolean().optional(),
  } satisfies Record<keyof OverhangConfig, z.ZodType>),
  locked: z.boolean(),
  printed: z.boolean(),
  pairId: z.string().min(1),
  pairRole: z.enum(['block', 'rest']),
  slant: slantSchema,
  halfTurned: z.boolean(),
  cellMask: binCellMaskSchema,
} satisfies Record<Exclude<keyof Bin, 'id'>, z.ZodType>;

export const binAddSchema = z.object(binFields).partial({
  clearanceHeight: true,
  customProperties: true,
  items: true,
  linkedDesignId: true,
  extendToMargin: true,
  marginTaper: true,
  overhang: true,
  locked: true,
  printed: true,
  pairId: true,
  pairRole: true,
  slant: true,
  halfTurned: true,
  cellMask: true,
});

/** `null` clears a field (see `BinUpdates`). */
const binPartialSchema = z
  .object({
    ...binFields,
    linkedDesignId: binFields.linkedDesignId.nullable(),
    overhang: binFields.overhang.nullable(),
    pairId: binFields.pairId.nullable(),
    pairRole: binFields.pairRole.nullable(),
    slant: binFields.slant.nullable(),
    cellMask: binFields.cellMask.nullable(),
  })
  .partial();

/** bin.update */
export const binUpdateSchema = z.object({
  id: binIdSchema,
  updates: binPartialSchema,
});

/** bin.delete */
export const binDeleteSchema = z.object({ id: binIdSchema });

/** bin.deleteBatch */
export const binDeleteBatchSchema = z.object({
  ids: z.array(binIdSchema).min(1).readonly(),
});

/** bin.duplicate */
export const binDuplicateSchema = z.object({ id: binIdSchema });

/** bin.moveToStaging */
export const binMoveToStagingSchema = z.object({ id: binIdSchema });

export const binMoveToStagingBatchSchema = z.object({
  ids: z.array(binIdSchema).min(1).readonly(),
});

export const binRestoreFromStagingSchema = z.object({
  ids: z.array(binIdSchema).min(1).readonly(),
  layerId: layerIdSchema,
});

/** bin.moveFromStaging */
export const binMoveFromStagingSchema = z.object({
  id: binIdSchema,
  layerId: layerIdSchema,
  x: z.number().min(0),
  y: z.number().min(0),
});

/** bin.fillLayer */
export const binFillLayerSchema = z.object({
  layerId: layerIdSchema,
  width: gridDim,
  depth: gridDim,
  categoryId: categoryIdSchema,
  halfGridMode: z.boolean().optional(),
});

/** bin.fillGaps */
export const binFillGapsSchema = z.object({
  layerId: layerIdSchema,
  categoryId: categoryIdSchema,
  halfGridMode: z.boolean().optional(),
});

/** bin.expandToFit */
export const binExpandToFitSchema = z.object({
  ids: z.array(binIdSchema).min(1),
});

/** bin.clearLayer */
export const binClearLayerSchema = z.object({ layerId: layerIdSchema });
/** layer.add: empty payload */
export const layerAddSchema = z.object({});

/** Partial layer fields for updates */
const layerPartialSchema = z
  .object({
    name: labelStr,
    height: z.number().min(CONSTRAINTS.MIN_LAYER_HEIGHT),
    id: layerIdSchema,
  })
  .partial();

/** layer.update */
export const layerUpdateSchema = z.object({
  id: layerIdSchema,
  updates: layerPartialSchema,
});

/** layer.delete */
export const layerDeleteSchema = z.object({ id: layerIdSchema });

/** layer.reorder */
export const layerReorderSchema = z.object({
  fromIndex: z.number().int().min(0),
  toIndex: z.number().int().min(0),
});
/** category.add: Omit<Category, 'id'> */
export const categoryAddSchema = z.object({
  name: labelStr.min(1),
  color: hexColor,
});

/** Partial category fields for updates */
const categoryPartialSchema = z
  .object({
    name: labelStr.min(1),
    color: hexColor,
    id: categoryIdSchema,
  })
  .partial();

/** category.update */
export const categoryUpdateSchema = z.object({
  id: categoryIdSchema,
  updates: categoryPartialSchema,
});

/** category.delete */
export const categoryDeleteSchema = z.object({ id: categoryIdSchema });
const measuredMmValue = z
  .number()
  .min(CONSTRAINTS.MEASURED_MM_MIN)
  .max(CONSTRAINTS.MEASURED_MM_MAX);

const binShift = z.number().multipleOf(0.5).min(-1).max(1);

/** drawer.update: UpdateDrawerPayload */
export const drawerUpdateSchema = z
  .object({
    width: drawerDim,
    depth: drawerDim,
    height: z.number().min(CONSTRAINTS.MIN_LAYER_HEIGHT),
    fractionalEdgeX: fractionalEdge,
    fractionalEdgeY: fractionalEdge,
    // Half the largest settable pitch (setGridUnitMm clamps to
    // GRID_PITCH_MM_MAX, not GRID_UNIT_MM_MAX); the command re-clamps to the
    // layout's own `drawerFrameShiftLimits`, which is half a pitch until an
    // oversize perimeter gives the lattice more room than that.
    gridShiftX: z
      .number()
      .min(-GRID_PITCH_MM_MAX / 2)
      .max(GRID_PITCH_MM_MAX / 2),
    gridShiftY: z
      .number()
      .min(-GRID_PITCH_MM_MAX / 2)
      .max(GRID_PITCH_MM_MAX / 2),
    // null clears the stored measurement
    measuredMm: z
      .object({
        width: measuredMmValue,
        depth: measuredMmValue,
        height: measuredMmValue.optional(),
      })
      .nullable(),
    shiftBins: z.object({ x: binShift, y: binShift }),
  })
  .partial();

export const drawerSetOutlineSchema = z.object({ outline: drawerOutlineSchema.nullable() });

export const layoutApplyChangeSetSchema = z.object({ changeSet: changeSetSchema });

/** layout.setName */
export const layoutSetNameSchema = z.object({ name: nameStr });

/** layout.setPrintBedSize */
export const layoutSetPrintBedSizeSchema = z.object({
  size: positiveMm,
  depth: positiveMm.optional(),
});

/** layout.setGridUnitMm */
export const layoutSetGridUnitMmSchema = z.object({ mm: positiveMm });

/** layout.setGridUnitMmY — `mm: null` clears the non-square Y pitch. */
export const layoutSetGridUnitMmYSchema = z.object({ mm: positiveMm.nullable() });

/** layout.setMagnetAnchor */
export const layoutSetMagnetAnchorSchema = z.object({ anchor: z.enum(['edge', 'center']) });

/** layout.setLowProfileBase */
export const layoutSetLowProfileBaseSchema = z.object({ enabled: z.boolean() });

/** layout.setHeightUnitMm */
export const layoutSetHeightUnitMmSchema = z.object({ mm: positiveMm });

/** Baseplate params schema */
// Max = gridUnitMm/2 (capped at 200mm) + max padding (100mm). UI derives a tighter bound per-layout.
const cornerRadiusMm = z.number().min(0).max(CORNER_RADIUS_MAX_MM);
/**
 * Chunk sizes for one axis of a custom split plan. Bounds only — that
 * the sizes actually sum to the plate is checked by `normalizeSplitOverride`,
 * which has the resolved dimensions this layer does not.
 */
const splitChunkSizes = z
  .array(z.number().min(0.5).max(CONSTRAINTS.GRID_MAX))
  .min(1)
  .max(CONSTRAINTS.GRID_MAX * 2);
const magnetClearanceMm = z.number().min(0).max(MAGNET_CLEARANCE_MAX_MM);
const baseplateParamsSchema = z.object({
  magnetHoles: z.boolean(),
  magnetDiameter: z.number().min(0.5).max(20),
  magnetClearance: magnetClearanceMm.optional(),
  magnetDepth: z.number().min(0.5).max(10),
  magnetCrushRibs: z.boolean().optional(),
  magnetChamfer: z.boolean().optional(),
  magnetPopOutHoles: z.boolean().optional(),
  paddingLeft: z.number().min(0).max(100),
  paddingRight: z.number().min(0).max(100),
  paddingFront: z.number().min(0).max(100),
  paddingBack: z.number().min(0).max(100),
  paddingAnchor: z.enum(['tl', 'tc', 'tr', 'ml', 'c', 'mr', 'bl', 'bc', 'br', 'custom']).optional(),
  overTile: z.boolean().optional(),
  overTileHalfGrid: z.boolean().optional(),
  overTileHalfGridSolidLeftover: z.boolean().optional(),
  wholeCellsOnly: z.boolean().optional(),
  connectorNubs: z.boolean().optional(),
  invertDovetails: z.boolean().optional(),
  preferIdenticalPieces: z.boolean().optional(),
  connectorStyle: z.enum(BASEPLATE_CONNECTOR_STYLES).optional(),
  connectorSlotsAllEdges: z.boolean().optional(),
  connectorFitOffset: z
    .number()
    .min(CONNECTOR_FIT_OFFSET_MIN)
    .max(CONNECTOR_FIT_OFFSET_MAX)
    .optional(),
  lightweight: z.boolean().optional(),
  solidFloor: z.boolean().optional(),
  ecoPlate: z.boolean().optional(),
  solidFloorThickness: z.number().min(SOLID_FLOOR_MIN_MM).max(SOLID_FLOOR_MAX_MM).optional(),
  syncWithLayout: z.boolean().optional(),
  baseplateWidth: z.number().min(CONSTRAINTS.GRID_MIN).max(CONSTRAINTS.GRID_MAX).optional(),
  baseplateDepth: z.number().min(CONSTRAINTS.GRID_MIN).max(CONSTRAINTS.GRID_MAX).optional(),
  fractionalEdgeX: fractionalEdge.optional(),
  fractionalEdgeY: fractionalEdge.optional(),
  detachMargins: z.boolean().optional(),
  detachMarginConnector: z.boolean().optional(),
  cornerRadius: cornerRadiusMm.optional(),
  cornerRadii: z
    .object({
      tl: cornerRadiusMm,
      tr: cornerRadiusMm,
      bl: cornerRadiusMm,
      br: cornerRadiusMm,
    })
    .optional(),
  stackPrint: z
    .object({
      enabled: z.boolean(),
      gapMm: z.number().min(STACK_PRINT_MIN_GAP_MM).max(STACK_PRINT_MAX_GAP_MM),
      copies: z.number().int().min(STACK_PRINT_MIN_COPIES).max(STACK_PRINT_MAX_COPIES).optional(),
      mixedSizes: z.boolean().optional(),
    })
    .optional(),
  splitOverride: z.object({ cols: splitChunkSizes, rows: splitChunkSizes }).optional(),
  // Paired with `api/_lib/baseplateValidation.ts`, which is deliberately no
  // tighter than this: a value the client accepts but the server rejects fails
  // the whole cloud sync rather than the one field.
  screwHoles: z
    .object({
      enabled: z.boolean(),
      diameter: z.number().min(SCREW_HOLE_MIN_DIAMETER_MM).max(SCREW_HOLE_MAX_DIAMETER_MM),
      headStyle: z.enum(['countersink', 'counterbore']),
      headDiameter: z
        .number()
        .min(SCREW_HEAD_MIN_DIAMETER_MM)
        .max(SCREW_HEAD_MAX_DIAMETER_MM)
        .optional(),
      counterboreDepth: z.number().min(0).max(SCREW_COUNTERBORE_MAX_DEPTH_MM).optional(),
      screwsPerPiece: z
        .number()
        .int()
        .min(SCREWS_PER_PIECE_MIN)
        .max(SCREWS_PER_PIECE_MAX)
        .optional(),
      edgeInsetCells: z
        .number()
        .int()
        .min(SCREW_EDGE_INSET_CELLS_MIN)
        .max(SCREW_EDGE_INSET_CELLS_MAX)
        .optional(),
      cellCorner: z.enum(['outer', 'inner']).optional(),
    })
    .optional(),
  mountMagnets: z
    .object({
      enabled: z.boolean(),
      diameter: z.number().min(MOUNT_MAGNET_MIN_DIAMETER_MM).max(MOUNT_MAGNET_MAX_DIAMETER_MM),
      clearance: magnetClearanceMm.optional(),
      depth: z.number().min(MOUNT_MAGNET_MIN_DEPTH_MM).max(MOUNT_MAGNET_MAX_DEPTH_MM),
      perPiece: z
        .number()
        .int()
        .min(MOUNT_MAGNETS_PER_PIECE_MIN)
        .max(MOUNT_MAGNETS_PER_PIECE_MAX)
        .optional(),
      chamfer: z.boolean().optional(),
      crushRibs: z.boolean().optional(),
    })
    .optional(),
} satisfies Record<keyof StoredBaseplateParams, z.ZodType>);

/** layout.setBaseplateParams */
export const layoutSetBaseplateParamsSchema = z.object({
  params: baseplateParamsSchema,
  gridShift: drawerUpdateSchema.pick({ gridShiftX: true, gridShiftY: true }).optional(),
});

/** layout.setActiveBaseplate */
export const layoutSetActiveBaseplateSchema = z.object({
  designId: z.string().min(1).nullable(),
  params: baseplateParamsSchema,
});
/**
 * Maps command type strings to their payload Zod schemas.
 * UI and restore commands are excluded (validation=false in their middleware profiles).
 */
export const COMMAND_SCHEMAS: Readonly<Partial<Record<CommandType, z.ZodType>>> = {
  // Bin commands
  'bin.add': binAddSchema,
  'bin.update': binUpdateSchema,
  'bin.delete': binDeleteSchema,
  'bin.deleteBatch': binDeleteBatchSchema,
  'bin.duplicate': binDuplicateSchema,
  'bin.moveToStaging': binMoveToStagingSchema,
  'bin.moveToStagingBatch': binMoveToStagingBatchSchema,
  'bin.restoreFromStaging': binRestoreFromStagingSchema,
  'bin.moveFromStaging': binMoveFromStagingSchema,
  'bin.fillLayer': binFillLayerSchema,
  'bin.fillGaps': binFillGapsSchema,
  'bin.expandToFit': binExpandToFitSchema,
  'bin.clearLayer': binClearLayerSchema,

  // Layer commands
  'layer.add': layerAddSchema,
  'layer.update': layerUpdateSchema,
  'layer.delete': layerDeleteSchema,
  'layer.reorder': layerReorderSchema,

  // Category commands
  'category.add': categoryAddSchema,
  'category.update': categoryUpdateSchema,
  'category.delete': categoryDeleteSchema,

  // Drawer/layout commands
  'drawer.update': drawerUpdateSchema,
  'drawer.setOutline': drawerSetOutlineSchema,
  'layout.setName': layoutSetNameSchema,
  'layout.setPrintBedSize': layoutSetPrintBedSizeSchema,
  'layout.setGridUnitMm': layoutSetGridUnitMmSchema,
  'layout.setGridUnitMmY': layoutSetGridUnitMmYSchema,
  'layout.setMagnetAnchor': layoutSetMagnetAnchorSchema,
  'layout.setLowProfileBase': layoutSetLowProfileBaseSchema,
  'layout.setHeightUnitMm': layoutSetHeightUnitMmSchema,
  'layout.setBaseplateParams': layoutSetBaseplateParamsSchema,
  'layout.setActiveBaseplate': layoutSetActiveBaseplateSchema,
  'layout.applyChangeSet': layoutApplyChangeSetSchema,

  // Library commands
  'library.createEntry': libraryCreateEntrySchema,
  'library.deleteEntry': libraryDeleteEntrySchema,
  'library.duplicateEntry': libraryDuplicateEntrySchema,
  'library.switchActive': librarySwitchActiveSchema,
  'library.updateEntry': libraryUpdateEntrySchema,
  'library.setAuthorName': librarySetAuthorNameSchema,
  'library.setCloudShare': librarySetCloudShareSchema,
  'library.clearCloudShare': libraryClearCloudShareSchema,
  'library.renameEntry': libraryRenameEntrySchema,
  'library.importLayout': libraryImportLayoutSchema,

  // Designer commands
  'designer.save': designerSaveSchema,
};

/**
 * Look up the Zod schema for a given command type.
 * Returns undefined for unregistered command types (forward-compatible).
 */
export function getCommandSchema(commandType: string): z.ZodType | undefined {
  return COMMAND_SCHEMAS[commandType as CommandType];
}
