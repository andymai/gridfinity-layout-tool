import * as z from "zod";
import { z as z$1 } from "zod";
import "immer";
export declare const drawerFitInput: z$1.ZodObject<{
  widthMm: z$1.ZodNumber;
  depthMm: z$1.ZodNumber;
  heightMm: z$1.ZodOptional<z$1.ZodNumber>;
  unit: z$1.ZodOptional<z$1.ZodEnum<{
    mm: "mm";
    in: "in";
  }>>;
}, z$1.core.$strict>;
type DrawerFitInput = z$1.infer<typeof drawerFitInput>;
/** A plan as the docs door and MCP take it: its bins name no design. */
declare const publicPlanInput: z$1.ZodObject<{
  bins: z$1.ZodArray<z$1.ZodObject<{
    label: z$1.ZodString;
    items: z$1.ZodOptional<z$1.ZodArray<z$1.ZodString>>;
    width: z$1.ZodNumber;
    depth: z$1.ZodNumber;
    height: z$1.ZodNumber;
    category: z$1.ZodOptional<z$1.ZodString>;
    use: z$1.ZodOptional<z$1.ZodEnum<{
      everyday: "everyday";
      occasional: "occasional";
    }>>;
    layer: z$1.ZodOptional<z$1.ZodNumber>;
    count: z$1.ZodOptional<z$1.ZodNumber>;
  }, z$1.core.$strict>>;
  title: z$1.ZodOptional<z$1.ZodString>;
  drawer: z$1.ZodOptional<z$1.ZodObject<{
    width: z$1.ZodNumber;
    depth: z$1.ZodNumber;
    height: z$1.ZodOptional<z$1.ZodNumber>;
    unit: z$1.ZodEnum<{
      mm: "mm";
      in: "in";
      cm: "cm";
    }>;
  }, z$1.core.$strict>>;
  grid: z$1.ZodOptional<z$1.ZodObject<{
    width: z$1.ZodNumber;
    depth: z$1.ZodNumber;
    height: z$1.ZodOptional<z$1.ZodNumber>;
  }, z$1.core.$strict>>;
  halfGrid: z$1.ZodOptional<z$1.ZodBoolean>;
  categories: z$1.ZodOptional<z$1.ZodArray<z$1.ZodString>>;
}, z$1.core.$strict>;
/** A plan as MCP takes it: its bins name no design, and it can name a print bed. */
declare const mcpPlanInput: z$1.ZodObject<{
  bins: z$1.ZodArray<z$1.ZodObject<{
    label: z$1.ZodString;
    items: z$1.ZodOptional<z$1.ZodArray<z$1.ZodString>>;
    width: z$1.ZodNumber;
    depth: z$1.ZodNumber;
    height: z$1.ZodNumber;
    category: z$1.ZodOptional<z$1.ZodString>;
    use: z$1.ZodOptional<z$1.ZodEnum<{
      everyday: "everyday";
      occasional: "occasional";
    }>>;
    layer: z$1.ZodOptional<z$1.ZodNumber>;
    count: z$1.ZodOptional<z$1.ZodNumber>;
  }, z$1.core.$strict>>;
  bed: z$1.ZodOptional<z$1.ZodObject<{
    width: z$1.ZodNumber;
    depth: z$1.ZodOptional<z$1.ZodNumber>;
    unit: z$1.ZodEnum<{
      mm: "mm";
      in: "in";
      cm: "cm";
    }>;
  }, z$1.core.$strict>>;
  title: z$1.ZodOptional<z$1.ZodString>;
  drawer: z$1.ZodOptional<z$1.ZodObject<{
    width: z$1.ZodNumber;
    depth: z$1.ZodNumber;
    height: z$1.ZodOptional<z$1.ZodNumber>;
    unit: z$1.ZodEnum<{
      mm: "mm";
      in: "in";
      cm: "cm";
    }>;
  }, z$1.core.$strict>>;
  grid: z$1.ZodOptional<z$1.ZodObject<{
    width: z$1.ZodNumber;
    depth: z$1.ZodNumber;
    height: z$1.ZodOptional<z$1.ZodNumber>;
  }, z$1.core.$strict>>;
  halfGrid: z$1.ZodOptional<z$1.ZodBoolean>;
  categories: z$1.ZodOptional<z$1.ZodArray<z$1.ZodString>>;
}, z$1.core.$strict>;
/** A plan as the app door and a plan link take it. */
declare const planInput: z$1.ZodObject<{
  bins: z$1.ZodArray<z$1.ZodObject<{
    label: z$1.ZodString;
    items: z$1.ZodOptional<z$1.ZodArray<z$1.ZodString>>;
    width: z$1.ZodNumber;
    depth: z$1.ZodNumber;
    height: z$1.ZodNumber;
    category: z$1.ZodOptional<z$1.ZodString>;
    use: z$1.ZodOptional<z$1.ZodEnum<{
      everyday: "everyday";
      occasional: "occasional";
    }>>;
    layer: z$1.ZodOptional<z$1.ZodNumber>;
    count: z$1.ZodOptional<z$1.ZodNumber>;
    design: z$1.ZodOptional<z$1.ZodString>;
  }, z$1.core.$strict>>;
  bed: z$1.ZodOptional<z$1.ZodObject<{
    width: z$1.ZodNumber;
    depth: z$1.ZodOptional<z$1.ZodNumber>;
    unit: z$1.ZodEnum<{
      mm: "mm";
      in: "in";
      cm: "cm";
    }>;
  }, z$1.core.$strict>>;
  title: z$1.ZodOptional<z$1.ZodString>;
  drawer: z$1.ZodOptional<z$1.ZodObject<{
    width: z$1.ZodNumber;
    depth: z$1.ZodNumber;
    height: z$1.ZodOptional<z$1.ZodNumber>;
    unit: z$1.ZodEnum<{
      mm: "mm";
      in: "in";
      cm: "cm";
    }>;
  }, z$1.core.$strict>>;
  grid: z$1.ZodOptional<z$1.ZodObject<{
    width: z$1.ZodNumber;
    depth: z$1.ZodNumber;
    height: z$1.ZodOptional<z$1.ZodNumber>;
  }, z$1.core.$strict>>;
  halfGrid: z$1.ZodOptional<z$1.ZodBoolean>;
  categories: z$1.ZodOptional<z$1.ZodArray<z$1.ZodString>>;
}, z$1.core.$strict>;
type PlanInput = z$1.infer<typeof planInput>;
/** What a panel draws for a plan: the grid, the bins on it, and the stash. */
interface PlanView {
  /** The name that an answer writes as `[[plan:handle]]`. */
  readonly handle: string;
  readonly title: string;
  readonly grid: {
    readonly width: number;
    readonly depth: number;
  };
  readonly bins: readonly {
    readonly label: string;
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly depth: number;
    readonly layer: number;
    readonly color: string;
  }[];
  readonly stashed: readonly {
    readonly label: string;
    readonly reason: string;
  }[];
  /** How many bins name one of the reader's designs, which the plan opens linked where it can. */
  readonly designBins?: number;
  readonly link: string;
}
export declare const drawerFitData: z$1.ZodObject<{
  drawerMm: z$1.ZodObject<{
    width: z$1.ZodNumber;
    depth: z$1.ZodNumber;
    height: z$1.ZodOptional<z$1.ZodNumber>;
  }, z$1.core.$strip>;
  grid: z$1.ZodNullable<z$1.ZodObject<{
    width: z$1.ZodNumber;
    depth: z$1.ZodNumber;
    gridWidthMm: z$1.ZodNumber;
    gridDepthMm: z$1.ZodNumber;
    freeWidthMm: z$1.ZodNumber;
    freeDepthMm: z$1.ZodNumber;
  }, z$1.core.$strip>>;
  halfGrid: z$1.ZodNullable<z$1.ZodObject<{
    width: z$1.ZodNumber;
    depth: z$1.ZodNumber;
    gridWidthMm: z$1.ZodNumber;
    gridDepthMm: z$1.ZodNumber;
    freeWidthMm: z$1.ZodNumber;
    freeDepthMm: z$1.ZodNumber;
  }, z$1.core.$strip>>;
  stacks: z$1.ZodArray<z$1.ZodObject<{
    count: z$1.ZodNumber;
    units: z$1.ZodNumber;
    totalMm: z$1.ZodNumber;
  }, z$1.core.$strip>>;
  link: z$1.ZodNullable<z$1.ZodString>;
}, z$1.core.$strip>;
type DrawerFitData = z$1.infer<typeof drawerFitData>;
export declare const planLayoutData: z$1.ZodObject<{
  title: z$1.ZodString;
  grid: z$1.ZodObject<{
    width: z$1.ZodNumber;
    depth: z$1.ZodNumber;
  }, z$1.core.$strip>;
  bins: z$1.ZodArray<z$1.ZodObject<{
    label: z$1.ZodString;
    x: z$1.ZodNumber;
    y: z$1.ZodNumber;
    width: z$1.ZodNumber;
    depth: z$1.ZodNumber;
    layer: z$1.ZodNumber;
    color: z$1.ZodString;
  }, z$1.core.$strip>>;
  stashed: z$1.ZodArray<z$1.ZodObject<{
    label: z$1.ZodString;
    reason: z$1.ZodString;
  }, z$1.core.$strip>>;
  halfGrid: z$1.ZodBoolean;
  free: z$1.ZodObject<{
    cells: z$1.ZodNumber;
    totalCells: z$1.ZodNumber;
    largest: z$1.ZodNullable<z$1.ZodObject<{
      width: z$1.ZodNumber;
      depth: z$1.ZodNumber;
    }, z$1.core.$strip>>;
  }, z$1.core.$strip>;
  splits: z$1.ZodArray<z$1.ZodObject<{
    category: z$1.ZodNullable<z$1.ZodString>;
    layer: z$1.ZodNumber;
    blocks: z$1.ZodNumber;
  }, z$1.core.$strip>>;
  largestFirst: z$1.ZodBoolean;
  bedMm: z$1.ZodObject<{
    width: z$1.ZodNumber;
    depth: z$1.ZodNumber;
  }, z$1.core.$strip>;
  printInPieces: z$1.ZodArray<z$1.ZodObject<{
    label: z$1.ZodString;
    width: z$1.ZodNumber;
    depth: z$1.ZodNumber;
    count: z$1.ZodNumber;
    pieces: z$1.ZodNumber;
    pieceSize: z$1.ZodObject<{
      width: z$1.ZodNumber;
      depth: z$1.ZodNumber;
    }, z$1.core.$strip>;
  }, z$1.core.$strip>>;
  stack: z$1.ZodObject<{
    tallest: z$1.ZodNumber;
    drawer: z$1.ZodNumber;
    drawerHeightGiven: z$1.ZodBoolean;
  }, z$1.core.$strip>;
  link: z$1.ZodString;
}, z$1.core.$strip>;
type PlanLayoutData = z$1.infer<typeof planLayoutData>;
export declare const savedLayoutData: z$1.ZodObject<{
  layoutId: z$1.ZodString;
  plan: z$1.ZodObject<{
    title: z$1.ZodString;
    grid: z$1.ZodObject<{
      width: z$1.ZodNumber;
      depth: z$1.ZodNumber;
    }, z$1.core.$strip>;
    bins: z$1.ZodArray<z$1.ZodObject<{
      label: z$1.ZodString;
      x: z$1.ZodNumber;
      y: z$1.ZodNumber;
      width: z$1.ZodNumber;
      depth: z$1.ZodNumber;
      layer: z$1.ZodNumber;
      color: z$1.ZodString;
    }, z$1.core.$strip>>;
    stashed: z$1.ZodArray<z$1.ZodObject<{
      label: z$1.ZodString;
      reason: z$1.ZodString;
    }, z$1.core.$strip>>;
    halfGrid: z$1.ZodBoolean;
    free: z$1.ZodObject<{
      cells: z$1.ZodNumber;
      totalCells: z$1.ZodNumber;
      largest: z$1.ZodNullable<z$1.ZodObject<{
        width: z$1.ZodNumber;
        depth: z$1.ZodNumber;
      }, z$1.core.$strip>>;
    }, z$1.core.$strip>;
    splits: z$1.ZodArray<z$1.ZodObject<{
      category: z$1.ZodNullable<z$1.ZodString>;
      layer: z$1.ZodNumber;
      blocks: z$1.ZodNumber;
    }, z$1.core.$strip>>;
    largestFirst: z$1.ZodBoolean;
    bedMm: z$1.ZodObject<{
      width: z$1.ZodNumber;
      depth: z$1.ZodNumber;
    }, z$1.core.$strip>;
    printInPieces: z$1.ZodArray<z$1.ZodObject<{
      label: z$1.ZodString;
      width: z$1.ZodNumber;
      depth: z$1.ZodNumber;
      count: z$1.ZodNumber;
      pieces: z$1.ZodNumber;
      pieceSize: z$1.ZodObject<{
        width: z$1.ZodNumber;
        depth: z$1.ZodNumber;
      }, z$1.core.$strip>;
    }, z$1.core.$strip>>;
    stack: z$1.ZodObject<{
      tallest: z$1.ZodNumber;
      drawer: z$1.ZodNumber;
      drawerHeightGiven: z$1.ZodBoolean;
    }, z$1.core.$strip>;
    link: z$1.ZodString;
  }, z$1.core.$strip>;
}, z$1.core.$strip>;
export declare const splitPlanData: z$1.ZodObject<{
  plateMm: z$1.ZodObject<{
    width: z$1.ZodNumber;
    depth: z$1.ZodNumber;
  }, z$1.core.$strip>;
  bedMm: z$1.ZodObject<{
    width: z$1.ZodNumber;
    depth: z$1.ZodNumber;
  }, z$1.core.$strip>;
  outcome: z$1.ZodEnum<{
    "one-piece": "one-piece";
    split: "split";
    "no-fit": "no-fit";
  }>;
  pieces: z$1.ZodArray<z$1.ZodObject<{
    label: z$1.ZodString;
    widthUnits: z$1.ZodNumber;
    depthUnits: z$1.ZodNumber;
  }, z$1.core.$strip>>;
  columns: z$1.ZodNumber;
  rows: z$1.ZodNumber;
  bedLoads: z$1.ZodNumber;
  overBed: z$1.ZodArray<z$1.ZodObject<{
    label: z$1.ZodString;
    overWidthMm: z$1.ZodNumber;
    overDepthMm: z$1.ZodNumber;
  }, z$1.core.$strip>>;
}, z$1.core.$strip>;
type SplitPlanData = z$1.infer<typeof splitPlanData>;
export declare const binSizeForData: z$1.ZodObject<{
  sizes: z$1.ZodArray<z$1.ZodObject<{
    label: z$1.ZodString;
    common: z$1.ZodNullable<z$1.ZodObject<{
      width: z$1.ZodNumber;
      depth: z$1.ZodNumber;
      height: z$1.ZodNumber;
      heightMm: z$1.ZodNumber;
      sharePercent: z$1.ZodNumber;
      basis: z$1.ZodEnum<{
        label: "label";
        similar: "similar";
      }>;
    }, z$1.core.$strip>>;
  }, z$1.core.$strip>>;
}, z$1.core.$strip>;
type BinSizeForData = z$1.infer<typeof binSizeForData>;
export declare const printEstimateData: z$1.ZodObject<{
  bins: z$1.ZodArray<z$1.ZodObject<{
    label: z$1.ZodOptional<z$1.ZodString>;
    width: z$1.ZodNumber;
    depth: z$1.ZodNumber;
    height: z$1.ZodNumber;
    count: z$1.ZodNumber;
    gramsEach: z$1.ZodNumber;
    minutesEach: z$1.ZodNumber;
  }, z$1.core.$strip>>;
  total: z$1.ZodObject<{
    bins: z$1.ZodNumber;
    grams: z$1.ZodNumber;
    meters: z$1.ZodNumber;
    minutes: z$1.ZodNumber;
    cost: z$1.ZodNumber;
  }, z$1.core.$strip>;
}, z$1.core.$strip>;
type PrintEstimateData = z$1.infer<typeof printEstimateData>;
/** What every tool handler gets from the door that runs it. */
interface ToolContext {
  /** The app origin that links in a result point to. */
  readonly origin: string;
}
interface ToolOutput<Data = unknown> {
  readonly isError: boolean;
  /** Text for the model. */
  readonly content: string;
  /** The same result for code. A result with `isError` has none. */
  readonly data?: Data;
}
interface DrawerFitOutput extends ToolOutput<DrawerFitData> {
  /**
   * The `?drawer=` link, or null when no whole-unit grid fits: the link opens
   * whole units only. Kept out of `content`: each door decides whether the
   * model sees it.
   */
  readonly drawerLink: string | null;
}
interface PlanLayoutOutput extends ToolOutput<PlanLayoutData> {
  readonly plan: PlanView | null;
}
export declare const MARGIN_NOTE = "The spare room is the total for a direction. The margin on one side depends on which grid the plate has and on where the grid sits on the plate. When the reader has a plate already and did not name its grid, ask which it has, or give the margin for each grid. Before the reader prints a part that they size from a margin, such as an overhang, tell them to read the padding of that side in the baseplate generator, or to measure the gap.";
export declare function runDrawerFit(input: DrawerFitInput, context: ToolContext): DrawerFitOutput;
/**
 * Result<T, E> - Discriminated union for operations that can fail.
 *
 * This module provides a type-safe way to handle operations that can either
 * succeed with a value or fail with an error. Inspired by Rust's Result type
 * with TypeScript ergonomics.
 *
 * @example
 * ```ts
 * import { Result, ok, err, isOk } from '@/core/result';
 *
 * function divide(a: number, b: number): Result<number, string> {
 *   if (b === 0) return err('Division by zero');
 *   return ok(a / b);
 * }
 *
 * const result = divide(10, 2);
 * if (isOk(result)) {
 *   console.log('Result:', result.value); // 5
 * }
 * ```
 */
/**
 * Success variant of Result.
 * Contains the successful value of type T.
 */
interface Ok<T> {
  readonly ok: true;
  readonly value: T;
}
/**
 * Failure variant of Result.
 * Contains the error of type E.
 */
interface Err<E> {
  readonly ok: false;
  readonly error: E;
}
/**
 * Result type - either Ok with a value or Err with an error.
 *
 * @template T - The type of the success value
 * @template E - The type of the error (defaults to Error)
 */
type Result<T, E = Error> = Ok<T> | Err<E>;
/**
 * Type guard to check if a Result is Ok.
 * Narrows the type to Ok<T>.
 *
 * @example
 * ```ts
 * const result = loadUser(id);
 * if (isOk(result)) {
 *   // TypeScript knows result.value is available here
 *   console.log(result.value.name);
 * }
 * ```
 */
export declare function isOk<T, E>(result: Result<T, E>): result is Ok<T>;
/**
 * Create a successful Result with a value.
 *
 * @example
 * ```ts
 * function findUser(id: string): Result<User, NotFoundError> {
 *   const user = users.get(id);
 *   if (user) return ok(user);
 *   return err(notFoundError(id));
 * }
 * ```
 */
export declare function ok<T>(value: T): Ok<T>;
/**
 * Create a failed Result with an error.
 *
 * @example
 * ```ts
 * function validateAge(age: number): Result<number, ValidationError> {
 *   if (age < 0) return err(validationError('Age cannot be negative'));
 *   return ok(age);
 * }
 * ```
 */
export declare function err<E>(error: E): Err<E>;
/**
 * Domain-specific error types with rich metadata.
 *
 * This module defines structured error types for each domain in the application:
 * - StorageError: Browser storage operations (localStorage, IndexedDB)
 * - ValidationError: Bin placement and layout validation
 * - LayoutError: Layout, layer, and category operations
 * - ApiError: Cloud sharing API operations
 *
 * All errors extend the base AppError interface which includes:
 * - kind: Discriminant for the error domain
 * - code: Unique error code from the catalog
 * - message: Default message for logging
 * - timestamp: When the error occurred
 * - metadata: Optional additional context
 * - cause: Optional original error for debugging
 */
/**
 * Reason codes for validation failures.
 * Matches the existing ValidationResult.reason type.
 */
/**
 * Union of all error codes used across domain error types.
 * Derived from the `code` field of each error interface.
 */
type ErrorCode = 'STORAGE_QUOTA_EXCEEDED' | 'STORAGE_NOT_FOUND' | 'STORAGE_CORRUPTED' | 'STORAGE_UNAVAILABLE' | 'STORAGE_NETWORK_ERROR' | 'STORAGE_MESH_MISSING' | 'STORAGE_NOT_SAVED' | 'STORAGE_NEWER_COPY' | 'VALIDATION_OUT_OF_BOUNDS' | 'VALIDATION_COLLISION' | 'VALIDATION_INVALID_LAYER' | 'VALIDATION_HEIGHT_EXCEEDED' | 'VALIDATION_BLOCKED_ZONE' | 'VALIDATION_IMPORT_FAILED' | 'LAYOUT_LAYER_LIMIT' | 'LAYOUT_CATEGORY_LIMIT' | 'LAYOUT_LIBRARY_LIMIT' | 'LAYOUT_LAST_ENTITY' | 'LAYOUT_INVALID_OPERATION' | 'API_RATE_LIMITED' | 'API_UNAUTHORIZED' | 'API_NOT_FOUND' | 'API_SERVER_ERROR' | 'API_NETWORK_ERROR' | 'API_TIMEOUT' | 'API_VALIDATION_ERROR' | 'API_CONTENT_BLOCKED' | 'API_SIZE_LIMIT' | 'API_BIN_LIMIT' | 'API_EXPIRED' | 'API_INVALID_EXPIRATION' | 'UNKNOWN_ERROR';
/**
 * Reason codes for validation failures.
 * Matches the existing ValidationResult.reason type.
 */
type ValidationFailureReason = 'out_of_bounds' | 'exceeds_width' | 'exceeds_depth' | 'exceeds_height' | 'invalid_layer' | 'collision' | 'blocked_zone' | 'outside_drawer';
/**
 * Base interface for all application errors.
 * Provides a consistent structure for error handling and logging.
 */
interface AppError {
  /** Discriminant for the error domain (StorageError, ValidationError, etc.) */
  readonly kind: string;
  /** Unique error code from the error catalog */
  readonly code: ErrorCode;
  /** Default message for logging/debugging */
  readonly message: string;
  /** Unix timestamp when the error occurred */
  readonly timestamp: number;
  /** Optional additional context for the error */
  readonly metadata?: Record<string, unknown>;
  /** Optional original error for debugging */
  readonly cause?: unknown;
}
/**
 * Error when bin placement is outside drawer bounds.
 */
interface ValidationOutOfBoundsError extends AppError {
  readonly kind: 'ValidationError';
  readonly code: 'VALIDATION_OUT_OF_BOUNDS';
  /** Specific reason for the bounds violation */
  readonly reason: ValidationFailureReason;
  /** The bin data that failed validation */
  readonly binData?: {
    x: number;
    y: number;
    width: number;
    depth: number;
  };
}
/**
 * Error when bin placement would collide with existing bins.
 */
interface ValidationCollisionError extends AppError {
  readonly kind: 'ValidationError';
  readonly code: 'VALIDATION_COLLISION';
  /** IDs of bins that would collide */
  readonly collidingBinIds?: string[];
}
/**
 * Error when referencing a layer that doesn't exist.
 */
interface ValidationInvalidLayerError extends AppError {
  readonly kind: 'ValidationError';
  readonly code: 'VALIDATION_INVALID_LAYER';
  /** The invalid layer ID */
  readonly layerId: string;
}
/**
 * Error when bin height exceeds available space.
 */
interface ValidationHeightExceededError extends AppError {
  readonly kind: 'ValidationError';
  readonly code: 'VALIDATION_HEIGHT_EXCEEDED';
  /** Requested height */
  readonly requested: number;
  /** Maximum allowed height */
  readonly max: number;
}
/**
 * Error when placement is blocked by clearance zone from tall bins.
 */
interface ValidationBlockedZoneError extends AppError {
  readonly kind: 'ValidationError';
  readonly code: 'VALIDATION_BLOCKED_ZONE';
  /** IDs of bins creating the blocked zone */
  readonly blockingBinIds?: string[];
}
/**
 * Error when imported layout fails validation.
 */
interface ValidationImportError extends AppError {
  readonly kind: 'ValidationError';
  readonly code: 'VALIDATION_IMPORT_FAILED';
  /** List of validation errors */
  readonly errors: string[];
}
/**
 * Union of all validation-related errors.
 */
type ValidationError = ValidationOutOfBoundsError | ValidationCollisionError | ValidationInvalidLayerError | ValidationHeightExceededError | ValidationBlockedZoneError | ValidationImportError;
/**
 * Branded Unit Types -- Compile-time unit safety.
 *
 * Prevents mixing millimeters, grid units, and height units in calculations.
 * Matches the existing branded ID pattern (BinId, LayerId, etc.) from ids.ts.
 *
 * Usage:
 *   const w: GridUnits = gridUnits(2);
 *   const mmValue: Mm = gridUnitsToMm(w, mm(42));
 *   // Compile error: const bad: Mm = w;
 */
/** Millimeters -- physical distance. */
type Mm = number & {
  readonly __brand: 'Mm';
};
/** Grid units -- drawer/bin coordinate system (default 42mm per unit). */
type GridUnits = number & {
  readonly __brand: 'GridUnits';
};
/** Height units -- vertical bin sizing (default 7mm per unit). */
type HeightUnits = number & {
  readonly __brand: 'HeightUnits';
};
type BinId = string & {
  readonly __brand: 'BinId';
};
type LayerId = string & {
  readonly __brand: 'LayerId';
};
type CategoryId = string & {
  readonly __brand: 'CategoryId';
};
type DesignId = string & {
  readonly __brand: 'DesignId';
};
type BaseplateDesignId = string & {
  readonly __brand: 'BaseplateDesignId';
};
/** Position of fractional edge when drawer has half-unit dimensions */
type FractionalEdge = 'start' | 'end';
/**
 * One cut applied to a drawer corner — authoring parameters for the
 * corner-cuts editor, echoed inside {@link DrawerOutline.authoring} so the
 * editor can round-trip. Dimensions in mm.
 */
type CornerCut = {
  readonly kind: 'none';
} | {
  readonly kind: 'chamfer';
  readonly size: number;
} | {
  readonly kind: 'radius';
  readonly r: number;
} | {
  readonly kind: 'notch';
  readonly w: number;
  readonly d: number;
};
/** Per-corner cuts (tl/tr = back-left/back-right in grid coords, y up). */
interface CornerCutParams {
  readonly tl: CornerCut;
  readonly tr: CornerCut;
  readonly bl: CornerCut;
  readonly br: CornerCut;
}
/** Which authoring surface produced an outline (round-trip hint only). */
type OutlineAuthoringKind = 'cells' | 'corners' | 'trace' | 'pen';
/**
 * Vertex of a drawer outline. Coordinates are drawer-local mm — origin at the
 * grid's bottom-left, spanning `[0, width·gridUnitMm] × [0, depth·gridUnitMm]`.
 */
interface OutlineVertex {
  readonly x: number;
  readonly y: number;
  /**
   * Arc bulge for the segment from this vertex to the next (DXF LWPOLYLINE
   * convention: `tan(sweep/4)`). 0/omitted = straight line. Positive = CCW
   * sweep, bowing the arc RIGHT of the travel direction — on this CCW loop,
   * away from the interior. `|bulge| ≤ 1` (arcs capped at 180°).
   */
  readonly bulge?: number;
}
/**
 * Non-rectangular drawer boundary: a single closed CCW loop of line segments
 * and circular arcs (implicitly closed last→first). Absent = full rectangle.
 *
 * The loop must be simple (non-self-intersecting), lie within the drawer's
 * grid extent, and enclose at least one grid cell of area. Interior holes are
 * unrepresentable by design (single loop). Everything downstream — placement
 * validation, hatching, baseplate generation — derives from this one field;
 * cell painting, bin-footprint tracing, corner cuts, and the pen editor are
 * authoring surfaces that write it.
 */
interface DrawerOutline {
  /**
   * Typed as a mutable array so Immer's `WritableDraft<Layout>` keeps working
   * in store slices (the `CellMask.cells` precedent) — but callers MUST NOT
   * mutate in place: geometry helpers memoize on the outline reference.
   * Always construct a fresh outline.
   */
  readonly vertices: OutlineVertex[];
  /** Which editor wrote this outline + its params, so it can reopen in the
   * same mode. Never trusted for geometry; sanitized server-side. */
  readonly authoring?: {
    readonly kind: OutlineAuthoringKind;
    readonly corners?: CornerCutParams;
  };
}
/**
 * The user's tape-measure reading of the physical drawer, in mm. Kept
 * alongside the derived grid dims so the fit slack stays visible after
 * commit and the baseplate panel can pre-fill padding from it. Never
 * consulted for geometry — the grid dims stay the source of truth.
 */
interface MeasuredDrawerMm {
  width: number;
  depth: number;
  height?: number;
}
/** Nine-point padding distribution anchor. First letter = vertical (t/m/b),
 * second = horizontal (l/c/r). 'custom' means user-edited per-side, no anchor. */
type PaddingAnchor = 'tl' | 'tc' | 'tr' | 'ml' | 'c' | 'mr' | 'bl' | 'bc' | 'br' | 'custom';
/**
 * Vertical stack-print configuration (experimental). By default, each group
 * of identical baseplate pieces is duplicated along Z. With mixedSizes enabled,
 * compatible tiles of one split plate can share a tower. The bottom prints upright (bed adhesion,
 * no overhang); every plate above it is flipped upside down (community practice
 * that minimizes overhangs), separated by a thin air gap so the tower snaps
 * apart after printing. Each physical stack is capped at how many tiles fit the
 * printer's build height (`stackHeightCap`, from
 * `settings.printSettings.maxPrintHeightMm`), so an over-tall group splits into
 * several stacks.
 *
 * Magnet holes, screws and solid floors are disabled while stacking; snap-clip
 * connectors are disabled. Explicit corner rounding stays on its own tiles.
 */
interface StackPrintParams {
  readonly enabled: boolean;
  /** Allow differently sized tiles from one split baseplate in a tower. */
  readonly mixedSizes?: boolean;
  /** Air gap between stacked copies (mm) — one print layer (~0.2mm) is typical. */
  readonly gapMm: Mm;
  /**
   * How many copies of the whole layout to print. Multiplies every unique
   * baseplate piece, so a single-plate layout stacks into a tower of N. Absent
   * ⇒ 1 (no duplication), preserving layouts saved before this field existed.
   */
  readonly copies?: number;
}
/**
 * A user-drawn split plan replacing the planner's automatic
 * tiling. `cols` / `rows` are the chunk sizes in grid units, front-to-back and
 * left-to-right in the order they are printed — the same shape the planner's
 * search produces, so every downstream consumer (margins, outline shaping,
 * fingerprint dedup, stack grouping) is unaffected.
 *
 * Order is the user's, so it is NOT run through `reorderForDisplay`: that pass
 * exists to prettify search output (largest-first, fractional pinning,
 * palindromic) and would silently move hand-placed seams.
 *
 * Meaningful only while it still describes the current plate — `cols` must sum
 * to the width and `rows` to the depth. `normalizeSplitOverride` drops it
 * otherwise, so a grid resize falls back to the automatic plan rather than
 * rendering a plan that disagrees with the geometry.
 */
interface SplitOverride {
  readonly cols: GridUnits[];
  readonly rows: GridUnits[];
}
/** How a screw head is recessed so it finishes flush with the surface it sits in.
 * A proud head lifts any bin seated over it, so there is no "plain" variant. */
type ScrewHeadStyle = 'countersink' | 'counterbore';
/**
 * Which magnet position in a cell a floor screw takes: the one toward the
 * piece's edge, or the one diagonally opposite it in the same cell. Relative to
 * the anchor, not the compass, so the choice survives the half-turn
 * `preferIdenticalPieces` applies.
 */
type ScrewCellCorner = 'outer' | 'inner';
/**
 * Mount-down screw holes: vertical through-holes that fasten a plate to
 * a drawer bottom, bench or wall. Distinct from the bin's `base.style: 'screw'`
 * (which anchors a BIN to a plate) and from the split-piece connectors (which
 * join plates to each other).
 *
 * Positions are derived, never authored: {@link screwsPerPiece} holes are placed
 * per SPLIT PIECE, not per plate, because an unfastened piece floats however
 * well its neighbours are screwed down.
 *
 * Each hole prefers the solid drawer-fit margin, which is full plate height and
 * needs no floor; then the solid post where four pockets meet, when the head
 * seats there clear of a bin's feet; and falls back to the pocket floor last.
 * That fallback is the only case that changes the plate's height: the pad under
 * the hole must be `recessDepth + SCREW_PAD_MIN_RETAIN_MM` thick, since a 2.3mm
 * countersink cannot be sunk into a 0.8mm floor.
 *
 * A magnet plate can escape that cost, but not automatically. Because the screw
 * is concentric with a magnet, the ø6.5 × 2mm magnet pocket can serve as the
 * head recess (screw in first, magnet dropped in over it). That only holds while
 * the head fits the pocket, so a ø8 countersink (too wide) and the 3mm
 * counterbore default (too deep) each still buy their own pad. See
 * `screwPadThicknessMm`.
 */
interface ScrewHoleParams {
  readonly enabled: boolean;
  /** Shaft CLEARANCE diameter. A thread-biting pilot hole would hold the plate
   * off the mounting surface rather than pull it down. */
  readonly diameter: Mm;
  readonly headStyle: ScrewHeadStyle;
  /** Head recess diameter. Absent ⇒ 8 for a countersink, 5.5 for a counterbore
   * (`resolveScrewHeadDiameter`), fixed so plates that omit it keep their shape.
   * New configs store it. */
  readonly headDiameter?: Mm;
  /** Counterbore depth. Ignored for a countersink, whose depth is derived from
   * the cone angle. Absent ⇒ `SCREW_COUNTERBORE_DEFAULT_DEPTH_MM`. */
  readonly counterboreDepth?: Mm;
  /** Holes per split piece. Absent ⇒ `SCREWS_PER_PIECE_DEFAULT`. */
  readonly screwsPerPiece?: number;
  /**
   * Grid units kept free of screws along every edge of each piece, for a drawer
   * whose lip covers the outer ring. Above 0 it also rules out the margin, which
   * sits under that lip. Absent ⇒ 0.
   */
  readonly edgeInsetCells?: number;
  /** Floor screws only. Absent ⇒ `'outer'`. */
  readonly cellCorner?: ScrewCellCorner;
}
/**
 * Mount magnets: blind holes opening on the plate's UNDERSIDE at the "+"
 * junctions where four pockets meet, so the plate holds to a steel drawer or
 * tool chest without growing taller. Distinct from `magnetHoles`, which hold
 * BINS to the plate from above.
 *
 * Only junctions interior to a printed piece qualify: a seam or the plate edge
 * has no solid junction to sit in. The pocket corners close in toward the
 * junction as they rise, so a hole too wide or deep for the plate's profile is
 * skipped rather than breaking into a pocket (see `mountMagnetFits`).
 */
interface MountMagnetParams {
  readonly enabled: boolean;
  readonly diameter: Mm;
  readonly depth: Mm;
  /** Magnets per split piece. Absent ⇒ `MOUNT_MAGNETS_PER_PIECE_DEFAULT`. */
  readonly perPiece?: number;
  /** 45° lead-in at each hole's mouth on the underside. Absent means off. */
  readonly chamfer?: boolean;
  /** Eight crush ribs inside each underside hole. Absent means off. */
  readonly crushRibs?: boolean;
}
/** Stored (persisted) baseplate config saved per-layout.
 * Padding is in mm; width/depth/gridUnitMm are NOT stored — they are derived from the
 * layout's drawer at generation time unless syncWithLayout is false, in which case
 * baseplateWidth/baseplateDepth override drawer dims. Bridged to the generation-time
 * {@link ResolvedBaseplateParams} via buildFullParams. */
interface StoredBaseplateParams {
  readonly magnetHoles: boolean;
  readonly magnetDiameter: Mm;
  readonly magnetDepth: Mm;
  /** Crush ribs in the magnet holes (press fit without glue). Absent means off. */
  readonly magnetCrushRibs?: boolean;
  /**
   * 45 degree lead-in at each magnet hole's mouth. Skipped on a lightweight
   * plate, whose magnet pads are too thin to open. Absent means off.
   */
  readonly magnetChamfer?: boolean;
  /** Small through-holes behind upward-opening magnet pockets for pushing magnets out. */
  readonly magnetPopOutHoles?: boolean;
  readonly paddingLeft: Mm;
  readonly paddingRight: Mm;
  readonly paddingFront: Mm;
  readonly paddingBack: Mm;
  readonly paddingAnchor?: PaddingAnchor;
  /**
   * Over-tile mode: fill the drawer-fit padding with functional Gridfinity grid
   * (a clipped tile per axis) instead of a solid plastic margin. A sub-threshold
   * sliver falls back to solid padding. Default false.
   */
  readonly overTile?: boolean;
  /**
   * Half-grid variant of over-tile: when over-tile is on, fill each margin with
   * true 21mm (0.5-unit) functional Gridfinity half-sockets first, then let the
   * sub-half-unit leftover fall back to the standard clipped tile. Only
   * meaningful when {@link overTile} is true. Default false (arbitrary clip).
   */
  readonly overTileHalfGrid?: boolean;
  /**
   * Half-grid leftover handling: when set, the sub-21mm remainder left after
   * packing 0.5-unit half-sockets stays solid plastic instead of becoming a
   * clipped grid pocket — so true half-grid cells read as distinct from the
   * unusable margin. Only meaningful when {@link overTileHalfGrid} is true.
   * Default false (leftover rendered as a clipped tile).
   */
  readonly overTileHalfGridSolidLeftover?: boolean;
  /**
   * Fit the grid to a custom perimeter by whole cells only: a cell the outline
   * crosses is dropped and the solid plate fills the margin, instead of keeping
   * a socket sliced to the outline. Sliced sockets hold nothing and leave the
   * boundary unfinished. Only meaningful with an `outline`.
   * Default false (sliced sockets kept).
   */
  readonly wholeCellsOnly?: boolean;
  /** Enable registration nubs/holes on split piece join edges (default false). */
  readonly connectorNubs?: boolean;
  /** Remove center floor material, keeping only magnet pads (default true). */
  readonly lightweight?: boolean;
  /** Hollow the straight grid joints while keeping the corner posts and a bottom bridge. */
  readonly ecoPlate?: boolean;
  /**
   * Leave a solid floor under every socket instead of cutting the pockets
   * through — a rigid/weighted plate (default false). The floor is added below
   * the 5mm socket, so the plate gets taller by {@link solidFloorThickness}; the
   * pocket depth (bin seating) is unchanged. With magnets it keeps the underside
   * continuous and the magnet holes are cut into it.
   */
  readonly solidFloor?: boolean;
  /**
   * Thickness (mm) of the {@link solidFloor}. Defaults to
   * `SOLID_FLOOR_DEFAULT_MM` (0.8mm) when omitted. Only meaningful when
   * `solidFloor` is true.
   */
  readonly solidFloorThickness?: Mm;
  /** When true (or undefined), grid dims are derived from the drawer. */
  readonly syncWithLayout?: boolean;
  /** Custom grid width in units, only used when syncWithLayout is false. */
  readonly baseplateWidth?: GridUnits;
  /** Custom grid depth in units, only used when syncWithLayout is false. */
  readonly baseplateDepth?: GridUnits;
  /** Swap tongue/groove convention on all join edges (default false). */
  readonly invertDovetails?: boolean;
  /**
   * When true, optimize for fewer unique part designs at the cost of more total
   * parts: split sizes are chosen to maximize same-size groups, dovetail
   * connectors become 180°-rotationally symmetric (M+F pair per cell boundary),
   * and pieces that are 180° rotations of each other share a fingerprint.
   *
   * Trade-off: produces 2× connector features per join boundary (denser BREP),
   * and may add 1–2 pieces compared to the piece-minimizing default.
   */
  readonly preferIdenticalPieces?: boolean;
  /**
   * Connector geometry on join edges when `connectorNubs` is enabled
   * (default 'dovetail'). 'puzzle' is a stronger integral connector — a jigsaw tab
   * (necked tongue/groove) that mechanically locks (the legacy 'dovetail' is a
   * near-flat slip fit; it's kept unchanged so plates already printed with it stay
   * reproducible). 'dovetailKey' cuts a female groove on both sides of each seam
   * and ships a separate, hammered-in dovetail key part instead of an integral
   * male tongue. 'snapClip' cuts a blind, ledged pocket on both sides of each seam
   * and ships a separate top-insert snap clip (a "staple") whose barbs catch the
   * pocket ledges. Only meaningful when `connectorNubs` is true.
   */
  readonly connectorStyle?: 'dovetail' | 'puzzle' | 'dovetailKey' | 'snapClip';
  /**
   * Cut the seam slot on the plate's exterior edges as well as on the join seams
   * between split pieces, so each piece is a standard 42mm-grid tile that can
   * key into any other plate printed later. Only meaningful for
   * the both-female styles (`dovetailKey`, `snapClip`) with `connectorNubs` on —
   * an integral tongue would protrude past the drawer-facing wall. Exterior
   * edges carrying drawer-fit padding are skipped (their wall is offset from the
   * grid, so a slot there would not line up). Default false.
   */
  readonly connectorSlotsAllEdges?: boolean;
  /**
   * User fit offset (mm) added to the per-side connector groove clearance to
   * compensate for printer/filament variation. Positive = looser,
   * negative = tighter; clamped so effective clearance never goes negative.
   * Default 0 / undefined leaves the nominal clearance unchanged. Only meaningful
   * when `connectorNubs` is true.
   */
  readonly connectorFitOffset?: number;
  /** Uniform outer corner radius in mm (default: Gridfinity spec 2.5mm). */
  readonly cornerRadius?: Mm;
  /** Per-corner radius overrides. When set, takes precedence over cornerRadius. */
  readonly cornerRadii?: {
    readonly tl: Mm;
    readonly tr: Mm;
    readonly bl: Mm;
    readonly br: Mm;
  };
  /** Which edge carries the half-unit column when baseplateWidth is fractional and syncWithLayout is false. Defaults to 'end' (right). */
  readonly fractionalEdgeX?: FractionalEdge;
  /** Which edge carries the half-unit row when baseplateDepth is fractional and syncWithLayout is false. Defaults to 'end' (top). */
  readonly fractionalEdgeY?: FractionalEdge;
  /**
   * Detach the drawer-fit padding into separate printable rail pieces so a bad
   * margin doesn't scrap the whole plate. Each side with padding ≥
   * {@link MARGIN_MIN_DETACH_MM} becomes its own rail; the body prints
   * padding-free on detached sides. Composes with {@link stackPrint}:
   * rails export as flat pieces alongside the stacked towers. Default false.
   */
  readonly detachMargins?: boolean;
  /**
   * Opt-in connector between the body and each detached margin rail. Adds a
   * tongue/groove at every body↔rail seam using the body's
   * {@link connectorStyle} so the rail attaches securely instead of relying on
   * friction. Only meaningful when {@link detachMargins} is true. Default false.
   */
  readonly detachMarginConnector?: boolean;
  /**
   * Vertical stack-print configuration. When enabled, each
   * identical-piece group exports as flipped, separated vertical stacks sized
   * to the quantity the drawer needs (× `sets`). Auto-disables snap-clip
   * connectors (dovetail/puzzle survive flipping). Omitted/undefined = no
   * stacking (single baseplate).
   */
  readonly stackPrint?: StackPrintParams;
  /**
   * User-drawn split plan overriding the automatic tiling.
   * Omitted/undefined = the planner chooses. See {@link SplitOverride}.
   */
  readonly splitOverride?: SplitOverride;
  /**
   * Mount-down screw holes. Omitted/undefined = no screw holes, keeping
   * plates saved before this field existed byte-identical. See
   * {@link ScrewHoleParams}.
   */
  readonly screwHoles?: ScrewHoleParams;
  /**
   * Underside mount magnets. Omitted/undefined = none. See
   * {@link MountMagnetParams}.
   */
  readonly mountMagnets?: MountMagnetParams;
}
/**
 * Cross-section shape of an outer-wall taper for drawer-fit "curved" bins
 *. Lives in core alongside {@link OverhangConfig} so both the placed-bin
 * `Bin.marginTaper` and the bin-designer `WallTaperConfig` share one source.
 */
type WallTaperProfile = 'chamfer' | 'fillet';
/**
 * Bottom-band taper on the outer wall for drawer-fit "curved" bins.
 *
 * The wall is full-width at the rim; over `bandHeight` it angles inward,
 * insetting each side by up to that side's overhang so the base returns toward
 * the nominal footprint (never below it). `profile` + `bandHeight` are shared;
 * per-side magnitude is the base inset (chamfer) or radius (fillet); 0 = that
 * side stays vertical.
 *
 * Stored rim-anchored, authored base-anchored: the designer panel presents this
 * as a `flare` added on top of a base overhang and writes `overhang = base +
 * flare`, `taper = flare`. The per-side clamp against overhang therefore never
 * binds in practice — it enforces "the base never drops below nominal", which
 * the additive form satisfies by construction.
 */
interface WallTaperConfig {
  /** Absent (legacy) → enabled is inferred from any non-zero side. */
  readonly enabled?: boolean;
  readonly profile: WallTaperProfile;
  /** How far up the wall the taper rises, in mm (clamped to wall height at build). */
  readonly bandHeight: number;
  /** Per-side magnitude, mm (>= 0). Chamfer: base inset. Fillet: radius. */
  readonly left: number;
  readonly right: number;
  readonly front: number;
  readonly back: number;
}
/**
 * Per-side outward expansion of a bin body, in mm.
 *
 * Each side grows the outer wall (and stacking lip) outward by the given
 * amount so the bin can fill a gap that an integral grid can't express — the
 * centering slack a drawer leaves, or the remainder when a span is divided
 * into pieces that aren't whole grid units. The base sockets/feet stay at the
 * nominal footprint, leaving a flat bottom under the overhang region: the
 * overhang does not protrude downward to fill an empty grid square.
 *
 * Values are outward-only (>= 0). All-zero (or omitted) means no overhang and
 * the bin uses the standard rectangle path with no geometry change.
 *
 * Coordinate convention matches the grid: `left`/`right` are -X/+X,
 * `front`/`back` are -Y/+Y.
 *
 * Lives in core rather than the designer because it describes both an authored
 * design parameter (`BinParams.overhang`) and a per-placement override
 * (`Bin.overhang`); `@/features/bin-designer/types` re-exports it so designer
 * code keeps its local import path.
 */
interface OverhangConfig {
  /** Absent (legacy designs) → enabled is inferred from any non-zero side. */
  readonly enabled?: boolean;
  readonly left: number;
  readonly right: number;
  readonly front: number;
  readonly back: number;
  /**
   * When true, add grid-aligned gridfinity feet under the overhang region
   * (clipped feet in any strip/corner wide enough to print; flat elsewhere).
   * When false (default), the overhang has a flat bottom — feet stay at the
   * nominal footprint.
   *
   * Compatibility rule: these feet seat in an over-tiled baseplate's edge
   * pockets only when the per-side overhang equals the baseplate's per-side
   * padding (and the bin sits against that wall). Both use the same `frameCells`
   * layout, and the foot is `CLEARANCE` smaller than the pocket — see
   * `overtileFit.scenario.test.ts`.
   */
  readonly feet?: boolean;
  /**
   * Optional bottom-band taper on the outer wall. Insets within the
   * overhang region only — the base never goes below nominal, so feet never
   * protrude. Composes with {@link feet}: the frame is laid out from the
   * overhang at the base (`overhangBaseSides`), not the rim, so feet stop where
   * the tapered wall does. Suppressed for custom-shape (`cellMask`) bins.
   */
  readonly taper?: WallTaperConfig;
}
/** The side a slanted bin's top leans toward, in the bin's frame (front = -Y, left = -X). */
declare const SLANT_SIDES: readonly ["front", "back", "left", "right"];
type SlantSide = (typeof SLANT_SIDES)[number];
/**
 * Leans everything above a bin's floor toward one side, keeping the socket
 * upright. A shear, not a rotation: every horizontal section keeps its shape
 * and moves sideways by `tan(angleDeg)` per mm of rise, so a wall's horizontal
 * thickness (what the slicer prints) holds at every height.
 *
 * Absent for upright bins, so their params serialize byte-identically.
 */
interface SlantConfig {
  readonly angleDeg: number;
  readonly side: SlantSide;
  /** Export a wedge the leaning top rests on, as a second part. */
  readonly endSupport?: boolean;
}
/**
 * Where magnet holes anchor within each grid cell.
 * - `edge` (default): a constant 8mm from the cell edge, so holes track the
 *   corners at any `gridUnitMm` — the true Gridfinity corner position.
 * - `center`: the legacy fixed 13mm from the cell center. Identical to `edge`
 *   at the standard 42mm grid; on larger grids the holes drift inward. Kept as
 *   a compatibility escape hatch for parts already printed against it.
 *
 * Layout-scoped so a layout's bins, lids, and baseplate share one anchor and
 * their magnets stay mutually mated. Only observable when `gridUnitMm > 42`.
 */
type MagnetAnchor = 'edge' | 'center';
interface Layout {
  version: string;
  name: string;
  drawer: Drawer;
  printBedSize: Mm;
  printBedDepth?: Mm;
  gridUnitMm: Mm;
  /**
   * mm per grid unit along the depth (Y) axis for a non-square grid.
   * `undefined` = square: the Y pitch equals {@link gridUnitMm}, and every
   * square layout stays byte-identical. A concrete value edits X and Y
   * independently (mirrors {@link BinParams.gridUnitMmY}). Resolve through
   * {@link effectiveGridUnitMmY} rather than reading this field directly.
   */
  gridUnitMmY?: Mm;
  heightUnitMm: Mm;
  /** Magnet hole placement anchor (default 'edge'). See {@link MagnetAnchor}. */
  magnetAnchor?: MagnetAnchor;
  /**
   * Low-profile base for the whole drawer: plate pockets, bin feet and lid stack
   * grids all lose `LOW_PROFILE_BAND_CUT_MM` from their vertical band, so every
   * bin gains that much interior at the same total height. Absent ⇒ standard;
   * `false` is never stored.
   */
  lowProfileBase?: true;
  categories: Category[];
  layers: Layer[];
  bins: Bin[];
  purpose?: string;
  baseplateParams?: StoredBaseplateParams;
  activeBaseplateId?: BaseplateDesignId | null;
  /**
   * Library folder holding the layout, present only on the cloud sync wire so
   * the placement survives the round-trip. The library entry is authoritative;
   * the editor's document, exports and shares never carry it.
   */
  folderId?: string | null;
}
interface Drawer {
  width: GridUnits;
  depth: GridUnits;
  height: HeightUnits;
  fractionalEdgeX?: FractionalEdge;
  fractionalEdgeY?: FractionalEdge;
  /** Non-rectangular boundary. Absent = full `width × depth` rectangle. */
  outline?: DrawerOutline;
  /**
   * Manual grid shift within a custom perimeter (mm per axis), composed on
   * top of the automatic lattice registration. Absent = 0.
   * Any shift beyond ±half pitch is equivalent to a different whole-cell
   * registration, so consumers clamp to that range. Only meaningful while
   * `outline` is present.
   */
  gridShiftX?: Mm;
  gridShiftY?: Mm;
  /** Measured physical drawer size. Absent until the user enters one. */
  measuredMm?: MeasuredDrawerMm;
}
interface Category {
  id: CategoryId;
  name: string;
  color: string;
}
interface Layer {
  id: LayerId;
  name: string;
  height: HeightUnits;
}
/**
 * One thing a bin holds, for finding it later. A map, not an inventory: there
 * is no stock level or check-out, and `qty` is only what the user typed.
 */
interface BinItem {
  id: string;
  name: string;
  qty?: number;
  note?: string;
}
interface Bin {
  id: BinId;
  layerId: LayerId;
  x: GridUnits;
  y: GridUnits;
  width: GridUnits;
  depth: GridUnits;
  height: HeightUnits;
  clearanceHeight?: HeightUnits;
  category: CategoryId;
  label: string;
  notes: string;
  customProperties?: Record<string, string>;
  items?: BinItem[];
  linkedDesignId?: DesignId;
  extendToMargin?: boolean;
  marginTaper?: {
    profile: WallTaperProfile;
    bandHeight: number;
    enabled?: boolean;
    flare?: number;
  };
  overhang?: OverhangConfig;
  slant?: SlantConfig;
  halfTurned?: boolean;
  locked?: boolean;
  pairId?: string;
  pairRole?: 'block' | 'rest';
}
type StashReason = 'too-tall' | 'stack-too-tall' | 'no-room' | 'no-support';
/**
 * `zones` gives each category one block of rows, never puts an occasional bin
 * in front of an everyday one, and gathers the free space. `zones-v3` puts
 * occasional bins in rows behind everyday ones and does not gather, and
 * `largest-first` is how links before v3 placed bins, so an old link still
 * opens the layout that its answer drew.
 */
type PlanArrangement = 'zones' | 'zones-v3' | 'largest-first';
interface PlannedBin {
  readonly label: string;
  readonly layer: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly depth: number;
  readonly height: number;
  readonly category: string;
  readonly color: string;
}
interface StashedBin {
  readonly label: string;
  readonly layer: number;
  readonly reason: StashReason;
}
interface PlanSplit {
  readonly category: string;
  readonly layer: number;
  readonly blocks: number;
}
interface PlanResult {
  readonly layout: Layout;
  readonly placed: readonly PlannedBin[];
  readonly stashed: readonly StashedBin[];
  readonly half: boolean;
  /**
   * How the bins went down. A `zones` plan can end as `zones-v3` or `largest-first`, and a
   * `zones-v3` one as `largest-first`, when the search stops or the other fits more bins.
   */
  readonly arrangement: PlanArrangement;
  /** Categories that no single block held, with the number of blocks that each one took. */
  readonly splits: readonly PlanSplit[];
}
/**
 * The layout that a plan describes: the grid for the drawer, and the bins
 * placed as `arrangement` says. A bin above layer 1 must rest on bins below
 * it, which is stricter than the app, where such a bin may rest on the plate.
 * Bins that do not fit go to the stash. The same input always gives the same
 * layout, so the server and the app that opens a `#plan=` link build the
 * same thing.
 */
declare function buildPlanLayout(input: PlanInput, arrangement?: PlanArrangement): Result<PlanResult, ValidationError>;
export declare function runPlanLayout(input: PlanInput, context: ToolContext, built?: ReturnType<typeof buildPlanLayout>): PlanLayoutOutput;
interface PlanForSave {
  readonly output: PlanLayoutOutput;
  readonly layout: Layout | null;
}
export declare function planForSave(input: PlanInput, context: ToolContext): PlanForSave;
export declare const planDrawersInput: z$1.ZodObject<{
  title: z$1.ZodOptional<z$1.ZodString>;
  drawers: z$1.ZodArray<z$1.ZodObject<{
    name: z$1.ZodString;
    drawer: z$1.ZodOptional<z$1.ZodObject<{
      width: z$1.ZodNumber;
      depth: z$1.ZodNumber;
      height: z$1.ZodOptional<z$1.ZodNumber>;
      unit: z$1.ZodEnum<{
        mm: "mm";
        in: "in";
        cm: "cm";
      }>;
    }, z$1.core.$strict>>;
    grid: z$1.ZodOptional<z$1.ZodObject<{
      width: z$1.ZodNumber;
      depth: z$1.ZodNumber;
      height: z$1.ZodOptional<z$1.ZodNumber>;
    }, z$1.core.$strict>>;
    halfGrid: z$1.ZodOptional<z$1.ZodBoolean>;
  }, z$1.core.$strict>>;
  categories: z$1.ZodOptional<z$1.ZodArray<z$1.ZodString>>;
  bed: z$1.ZodOptional<z$1.ZodObject<{
    width: z$1.ZodNumber;
    depth: z$1.ZodOptional<z$1.ZodNumber>;
    unit: z$1.ZodEnum<{
      mm: "mm";
      in: "in";
      cm: "cm";
    }>;
  }, z$1.core.$strict>>;
  bins: z$1.ZodArray<z$1.ZodObject<{
    width: z$1.ZodNumber;
    depth: z$1.ZodNumber;
    height: z$1.ZodNumber;
    count: z$1.ZodOptional<z$1.ZodNumber>;
    label: z$1.ZodString;
    category: z$1.ZodOptional<z$1.ZodString>;
    items: z$1.ZodOptional<z$1.ZodArray<z$1.ZodString>>;
    use: z$1.ZodOptional<z$1.ZodEnum<{
      everyday: "everyday";
      occasional: "occasional";
    }>>;
    drawer: z$1.ZodOptional<z$1.ZodString>;
  }, z$1.core.$strict>>;
}, z$1.core.$strict>;
type PlanDrawersInput = z$1.infer<typeof planDrawersInput>;
export declare const planDrawersData: z$1.ZodObject<{
  drawers: z$1.ZodArray<z$1.ZodObject<{
    name: z$1.ZodString;
    title: z$1.ZodString;
    grid: z$1.ZodObject<{
      width: z$1.ZodNumber;
      depth: z$1.ZodNumber;
    }, z$1.core.$strip>;
    heightUnits: z$1.ZodNumber;
    bins: z$1.ZodArray<z$1.ZodObject<{
      label: z$1.ZodString;
      x: z$1.ZodNumber;
      y: z$1.ZodNumber;
      width: z$1.ZodNumber;
      depth: z$1.ZodNumber;
      color: z$1.ZodString;
    }, z$1.core.$strip>>;
    stashed: z$1.ZodArray<z$1.ZodObject<{
      label: z$1.ZodString;
      reason: z$1.ZodString;
    }, z$1.core.$strip>>;
    freeCells: z$1.ZodNumber;
    link: z$1.ZodString;
  }, z$1.core.$strip>>;
  left: z$1.ZodArray<z$1.ZodObject<{
    label: z$1.ZodString;
    reason: z$1.ZodString;
  }, z$1.core.$strip>>;
  splitCategories: z$1.ZodArray<z$1.ZodObject<{
    category: z$1.ZodString;
    drawers: z$1.ZodArray<z$1.ZodString>;
  }, z$1.core.$strip>>;
}, z$1.core.$strip>;
type PlanDrawersData = z$1.infer<typeof planDrawersData>;
interface PlanMapSource {
  readonly grid: {
    readonly width: number;
    readonly depth: number;
  };
  readonly bins: readonly {
    readonly label: string;
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly depth: number;
    readonly layer: number;
    readonly color: string;
  }[];
}
interface PlanDrawersOutput extends ToolOutput<PlanDrawersData> {
  /** One map for each drawer with a bin, in the order of the drawers. */
  readonly maps: readonly {
    readonly name: string;
    readonly map: PlanMapSource;
  }[];
}
export declare function runPlanDrawers(input: PlanDrawersInput, context: ToolContext): PlanDrawersOutput;
export declare const checkLayoutInput: z$1.ZodObject<{
  layout: z$1.ZodRecord<z$1.ZodString, z$1.ZodUnknown>;
}, z$1.core.$strip>;
type CheckLayoutInput = z$1.infer<typeof checkLayoutInput>;
export declare const checkLayoutData: z$1.ZodObject<{
  title: z$1.ZodString;
  grid: z$1.ZodObject<{
    width: z$1.ZodNumber;
    depth: z$1.ZodNumber;
  }, z$1.core.$strip>;
  layers: z$1.ZodNumber;
  bins: z$1.ZodArray<z$1.ZodObject<{
    label: z$1.ZodString;
    x: z$1.ZodNumber;
    y: z$1.ZodNumber;
    width: z$1.ZodNumber;
    depth: z$1.ZodNumber;
    layer: z$1.ZodNumber;
    color: z$1.ZodString;
  }, z$1.core.$strip>>;
  stashed: z$1.ZodArray<z$1.ZodString>;
  findings: z$1.ZodArray<z$1.ZodObject<{
    code: z$1.ZodEnum<{
      binsOverlap: "binsOverlap";
      binOutOfDrawer: "binOutOfDrawer";
      binTooTall: "binTooTall";
      binsInStash: "binsInStash";
      sizeOutOfRange: "sizeOutOfRange";
      featureUnavailable: "featureUnavailable";
      lidIssue: "lidIssue";
      needsSplit: "needsSplit";
      partOverBed: "partOverBed";
      pieceOverBed: "pieceOverBed";
      plateOverDrawer: "plateOverDrawer";
      pocketsMeet: "pocketsMeet";
      pocketThinWall: "pocketThinWall";
      pocketInWall: "pocketInWall";
      pocketUnderLip: "pocketUnderLip";
      pocketThinFloor: "pocketThinFloor";
      pocketThinIsland: "pocketThinIsland";
      pocketOffFloor: "pocketOffFloor";
      pocketCutShort: "pocketCutShort";
      pocketsUnchecked: "pocketsUnchecked";
      pocketsTooMany: "pocketsTooMany";
    }>;
    severity: z$1.ZodEnum<{
      problem: "problem";
      warning: "warning";
    }>;
    count: z$1.ZodOptional<z$1.ZodNumber>;
    mm: z$1.ZodOptional<z$1.ZodNumber>;
    names: z$1.ZodOptional<z$1.ZodArray<z$1.ZodString>>;
    key: z$1.ZodOptional<z$1.ZodString>;
  }, z$1.core.$strict>>;
  designs: z$1.ZodNumber;
  link: z$1.ZodString;
}, z$1.core.$strip>;
type CheckLayoutData = z$1.infer<typeof checkLayoutData>;
interface CheckLayoutOutput extends ToolOutput<CheckLayoutData> {
  readonly map: PlanMapSource | null;
}
export declare function runCheckLayout(input: CheckLayoutInput, context: ToolContext): CheckLayoutOutput;
export declare const PLAN_MAP_FONT = "Atkinson Hyperlegible";
interface PlanMapSvg {
  readonly svg: string;
  /** The size of the view box, in map units. */
  readonly width: number;
  readonly height: number;
}
/** The drawer map as a standalone SVG: the drawer from above, with its front at the bottom. */
export declare function planMapSvg(plan: PlanMapSource): PlanMapSvg;
/**
 * The newest link version that this app reads. A link opens with the
 * placement of its own version, as the answer that gave it drew: largest
 * first before v3, and zones without gathered free space at v3. A plan writes
 * v6 only when it names a print bed and v5 only when a bin names a design, so
 * an older app asks for an update instead of refusing the field, and every
 * other plan still opens there.
 */
export declare const PLAN_LINK_VERSION = 6;
/**
 * Tools that read the reader's own app data in their browser, after they
 * allow it. The browser sends the data below, the server checks it against
 * these schemas, and the format functions write what the model reads, so the
 * model never gets text from the browser outside a checked field.
 */
export declare const READER_TOOL_NAMES: readonly ["list_my_layouts", "read_my_layout", "read_my_settings"];
type ReaderToolName = (typeof READER_TOOL_NAMES)[number];
export declare const READER_LIMITS: {
  readonly LAYOUTS: 50;
  readonly BINS: 80;
  readonly ITEMS_PER_BIN: 3;
  readonly STASHED: 20;
  /** UTF-8 bytes of a layout's data, under the server's 32 KB result cap. */
  readonly LAYOUT_BYTES: 30000;
  /** The largest count that a read carries. */
  readonly COUNT: 100000;
};
export declare const listMyLayoutsInput: z$1.ZodObject<{}, z$1.core.$strict>;
export declare const readMyLayoutInput: z$1.ZodObject<{
  layoutId: z$1.ZodOptional<z$1.ZodString>;
}, z$1.core.$strict>;
export declare const readMySettingsInput: z$1.ZodObject<{}, z$1.core.$strict>;
/** For a caller outside the app, which has no open layout. */
export declare const readSavedLayoutInput: z$1.ZodObject<{
  layoutId: z$1.ZodString;
}, z$1.core.$strict>;
export declare const myLayoutsData: z$1.ZodObject<{
  total: z$1.ZodNumber;
  layouts: z$1.ZodArray<z$1.ZodObject<{
    id: z$1.ZodString;
    name: z$1.ZodString;
    active: z$1.ZodBoolean;
    grid: z$1.ZodObject<{
      width: z$1.ZodNumber;
      depth: z$1.ZodNumber;
      height: z$1.ZodNumber;
    }, z$1.core.$strict>;
    bins: z$1.ZodNumber;
    layers: z$1.ZodNumber;
    modified: z$1.ZodNullable<z$1.ZodString>;
    folder: z$1.ZodOptional<z$1.ZodNullable<z$1.ZodObject<{
      id: z$1.ZodString;
      path: z$1.ZodArray<z$1.ZodString>;
    }, z$1.core.$strict>>>;
  }, z$1.core.$strict>>;
}, z$1.core.$strict>;
type MyLayoutsData = z$1.infer<typeof myLayoutsData>;
declare const myLayoutData: z$1.ZodObject<{
  name: z$1.ZodString;
  modified: z$1.ZodNullable<z$1.ZodString>;
  grid: z$1.ZodObject<{
    width: z$1.ZodNumber;
    depth: z$1.ZodNumber;
    height: z$1.ZodNumber;
  }, z$1.core.$strict>;
  pitchMm: z$1.ZodObject<{
    x: z$1.ZodNumber;
    y: z$1.ZodNumber;
    height: z$1.ZodNumber;
  }, z$1.core.$strict>;
  drawerMm: z$1.ZodOptional<z$1.ZodObject<{
    width: z$1.ZodNumber;
    depth: z$1.ZodNumber;
    height: z$1.ZodOptional<z$1.ZodNumber>;
  }, z$1.core.$strict>>;
  shaped: z$1.ZodBoolean;
  printBedMm: z$1.ZodObject<{
    width: z$1.ZodNumber;
    depth: z$1.ZodNumber;
  }, z$1.core.$strict>;
  magnets: z$1.ZodNullable<z$1.ZodBoolean>;
  layers: z$1.ZodArray<z$1.ZodObject<{
    id: z$1.ZodOptional<z$1.ZodString>;
    name: z$1.ZodString;
    height: z$1.ZodNumber;
    bins: z$1.ZodNumber;
  }, z$1.core.$strict>>;
  categories: z$1.ZodOptional<z$1.ZodArray<z$1.ZodObject<{
    id: z$1.ZodString;
    name: z$1.ZodString;
  }, z$1.core.$strict>>>;
  freeCells: z$1.ZodNumber;
  bins: z$1.ZodArray<z$1.ZodObject<{
    id: z$1.ZodOptional<z$1.ZodString>;
    label: z$1.ZodString;
    layer: z$1.ZodNumber;
    x: z$1.ZodNumber;
    y: z$1.ZodNumber;
    width: z$1.ZodNumber;
    depth: z$1.ZodNumber;
    height: z$1.ZodNumber;
    category: z$1.ZodString;
    items: z$1.ZodArray<z$1.ZodString>;
    moreItems: z$1.ZodNumber;
  }, z$1.core.$strict>>;
  moreBins: z$1.ZodNumber;
  stashed: z$1.ZodArray<z$1.ZodObject<{
    id: z$1.ZodOptional<z$1.ZodString>;
    label: z$1.ZodString;
    width: z$1.ZodNumber;
    depth: z$1.ZodNumber;
    height: z$1.ZodNumber;
  }, z$1.core.$strict>>;
  moreStashed: z$1.ZodNumber;
}, z$1.core.$strict>;
type MyLayoutData = z$1.infer<typeof myLayoutData>;
export declare const readMyLayoutData: z$1.ZodObject<{
  layout: z$1.ZodNullable<z$1.ZodObject<{
    name: z$1.ZodString;
    modified: z$1.ZodNullable<z$1.ZodString>;
    grid: z$1.ZodObject<{
      width: z$1.ZodNumber;
      depth: z$1.ZodNumber;
      height: z$1.ZodNumber;
    }, z$1.core.$strict>;
    pitchMm: z$1.ZodObject<{
      x: z$1.ZodNumber;
      y: z$1.ZodNumber;
      height: z$1.ZodNumber;
    }, z$1.core.$strict>;
    drawerMm: z$1.ZodOptional<z$1.ZodObject<{
      width: z$1.ZodNumber;
      depth: z$1.ZodNumber;
      height: z$1.ZodOptional<z$1.ZodNumber>;
    }, z$1.core.$strict>>;
    shaped: z$1.ZodBoolean;
    printBedMm: z$1.ZodObject<{
      width: z$1.ZodNumber;
      depth: z$1.ZodNumber;
    }, z$1.core.$strict>;
    magnets: z$1.ZodNullable<z$1.ZodBoolean>;
    layers: z$1.ZodArray<z$1.ZodObject<{
      id: z$1.ZodOptional<z$1.ZodString>;
      name: z$1.ZodString;
      height: z$1.ZodNumber;
      bins: z$1.ZodNumber;
    }, z$1.core.$strict>>;
    categories: z$1.ZodOptional<z$1.ZodArray<z$1.ZodObject<{
      id: z$1.ZodString;
      name: z$1.ZodString;
    }, z$1.core.$strict>>>;
    freeCells: z$1.ZodNumber;
    bins: z$1.ZodArray<z$1.ZodObject<{
      id: z$1.ZodOptional<z$1.ZodString>;
      label: z$1.ZodString;
      layer: z$1.ZodNumber;
      x: z$1.ZodNumber;
      y: z$1.ZodNumber;
      width: z$1.ZodNumber;
      depth: z$1.ZodNumber;
      height: z$1.ZodNumber;
      category: z$1.ZodString;
      items: z$1.ZodArray<z$1.ZodString>;
      moreItems: z$1.ZodNumber;
    }, z$1.core.$strict>>;
    moreBins: z$1.ZodNumber;
    stashed: z$1.ZodArray<z$1.ZodObject<{
      id: z$1.ZodOptional<z$1.ZodString>;
      label: z$1.ZodString;
      width: z$1.ZodNumber;
      depth: z$1.ZodNumber;
      height: z$1.ZodNumber;
    }, z$1.core.$strict>>;
    moreStashed: z$1.ZodNumber;
  }, z$1.core.$strict>>;
}, z$1.core.$strict>;
type ReadMyLayoutData = z$1.infer<typeof readMyLayoutData>;
export declare const mySettingsData: z$1.ZodObject<{
  measureUnit: z$1.ZodEnum<{
    mm: "mm";
    in: "in";
    cm: "cm";
  }>;
  printBedMm: z$1.ZodObject<{
    width: z$1.ZodNumber;
    depth: z$1.ZodNumber;
  }, z$1.core.$strict>;
  gridUnitMm: z$1.ZodNumber;
  heightUnitMm: z$1.ZodNumber;
  nozzleMm: z$1.ZodNumber;
  layerHeightMm: z$1.ZodNumber;
  maxPrintHeightMm: z$1.ZodNumber;
}, z$1.core.$strict>;
type MySettingsData = z$1.infer<typeof mySettingsData>;
export declare function formatMyLayouts(data: MyLayoutsData): string;
export declare function formatReadMyLayout(data: ReadMyLayoutData): string;
export declare function formatMySettings(data: MySettingsData): string;
export declare const listMyFoldersInput: z$1.ZodObject<{}, z$1.core.$strict>;
/** The folder of one item in a list: its id, and the names from the top level down to it. */
declare const folderRef: z$1.ZodObject<{
  id: z$1.ZodString;
  path: z$1.ZodArray<z$1.ZodString>;
}, z$1.core.$strict>;
type FolderRef = z$1.infer<typeof folderRef>;
export declare const myFoldersData: z$1.ZodObject<{
  total: z$1.ZodNumber;
  folders: z$1.ZodArray<z$1.ZodObject<{
    id: z$1.ZodString;
    name: z$1.ZodString;
    parentId: z$1.ZodNullable<z$1.ZodString>;
    path: z$1.ZodArray<z$1.ZodString>;
    kind: z$1.ZodOptional<z$1.ZodEnum<{
      unit: "unit";
      place: "place";
      area: "area";
    }>>;
  }, z$1.core.$strict>>;
}, z$1.core.$strict>;
type MyFoldersData = z$1.infer<typeof myFoldersData>;
/** A layout as the sync store holds it. The server checked it when the app saved it. */
interface StoredLayout {
  readonly id: string;
  readonly modifiedAt: number;
  readonly layout: unknown;
}
/** The folders of the account by id, from `folderRefs`. Absent when the caller read none. */
type Folders = ReadonlyMap<string, FolderRef>;
/** The list for `list_my_layouts`. `total` counts each saved layout, also one that is not in `stored`. */
export declare function listStoredLayouts(total: number, stored: readonly StoredLayout[], folders?: Folders): ToolOutput<MyLayoutsData>;
/** The result for `read_my_layout`: the layout, or null for one that is not there or that no reader can show. */
export declare function readStoredLayout(stored: StoredLayout | null): ToolOutput<ReadMyLayoutData>;
/**
 * Reads that only the app door lists: the reader's bin designs and the
 * baseplate of their open layout. As with the layout reads, the browser
 * sends data, the server checks it against these schemas, and the format
 * functions write what the model reads.
 */
export declare const DESIGN_READER_TOOL_NAMES: readonly ["list_my_designs", "read_my_design", "read_my_baseplate", "read_my_cutouts"];
type DesignReaderToolName = (typeof DESIGN_READER_TOOL_NAMES)[number];
export declare const DESIGN_READER_LIMITS: {
  readonly DESIGNS: 50;
  /** Items of one list in the settings; a longer list is cut and named in `cut`. */
  readonly LIST_ITEMS: 48;
  readonly STRING: 400;
  readonly KEY: 64;
  readonly DEPTH: 12;
  readonly KEYS: 120;
  readonly CUT: 40;
  readonly CUT_PATH: 200;
  /** UTF-8 bytes of a read, under the server's 32 KB result cap. */
  readonly BYTES: 30000;
};
export declare const listMyDesignsInput: z$1.ZodObject<{}, z$1.core.$strict>;
export declare const readMyDesignInput: z$1.ZodObject<{
  designId: z$1.ZodOptional<z$1.ZodString>;
}, z$1.core.$strict>;
export declare const readMyBaseplateInput: z$1.ZodObject<{}, z$1.core.$strict>;
export declare const readSavedBaseplateInput: z$1.ZodObject<{
  layoutId: z$1.ZodString;
}, z$1.core.$strict>;
/** For a caller outside the app, which has no open design. */
export declare const readSavedDesignInput: z$1.ZodObject<{
  designId: z$1.ZodString;
}, z$1.core.$strict>;
export declare const myDesignsData: z$1.ZodObject<{
  total: z$1.ZodNumber;
  designs: z$1.ZodArray<z$1.ZodObject<{
    id: z$1.ZodString;
    name: z$1.ZodString;
    open: z$1.ZodBoolean;
    size: z$1.ZodNullable<z$1.ZodObject<{
      width: z$1.ZodNumber;
      depth: z$1.ZodNumber;
      height: z$1.ZodNumber;
    }, z$1.core.$strict>>;
    linkedBins: z$1.ZodNumber;
    modified: z$1.ZodNullable<z$1.ZodString>;
  }, z$1.core.$strict>>;
}, z$1.core.$strict>;
type MyDesignsData = z$1.infer<typeof myDesignsData>;
declare const myDesignData: z$1.ZodObject<{
  id: z$1.ZodNullable<z$1.ZodString>;
  name: z$1.ZodString;
  open: z$1.ZodBoolean;
  modified: z$1.ZodNullable<z$1.ZodString>;
  linkedBins: z$1.ZodNumber;
  settings: z$1.ZodRecord<z$1.ZodString, z$1.ZodUnknown>;
  cut: z$1.ZodArray<z$1.ZodObject<{
    path: z$1.ZodString;
    total: z$1.ZodNumber;
  }, z$1.core.$strict>>;
  omitted: z$1.ZodArray<z$1.ZodString>;
}, z$1.core.$strict>;
type MyDesignData = z$1.infer<typeof myDesignData>;
export declare const readMyDesignData: z$1.ZodObject<{
  design: z$1.ZodNullable<z$1.ZodObject<{
    id: z$1.ZodNullable<z$1.ZodString>;
    name: z$1.ZodString;
    open: z$1.ZodBoolean;
    modified: z$1.ZodNullable<z$1.ZodString>;
    linkedBins: z$1.ZodNumber;
    settings: z$1.ZodRecord<z$1.ZodString, z$1.ZodUnknown>;
    cut: z$1.ZodArray<z$1.ZodObject<{
      path: z$1.ZodString;
      total: z$1.ZodNumber;
    }, z$1.core.$strict>>;
    omitted: z$1.ZodArray<z$1.ZodString>;
  }, z$1.core.$strict>>;
  missing: z$1.ZodNullable<z$1.ZodEnum<{
    notOpen: "notOpen";
    notBin: "notBin";
    notFound: "notFound";
  }>>;
}, z$1.core.$strict>;
type ReadMyDesignData = z$1.infer<typeof readMyDesignData>;
declare const myBaseplateData: z$1.ZodObject<{
  layout: z$1.ZodString;
  grid: z$1.ZodObject<{
    width: z$1.ZodNumber;
    depth: z$1.ZodNumber;
  }, z$1.core.$strict>;
  pitchMm: z$1.ZodObject<{
    x: z$1.ZodNumber;
    y: z$1.ZodNumber;
  }, z$1.core.$strict>;
  drawerMm: z$1.ZodOptional<z$1.ZodObject<{
    width: z$1.ZodNumber;
    depth: z$1.ZodNumber;
  }, z$1.core.$strict>>;
  printBedMm: z$1.ZodObject<{
    width: z$1.ZodNumber;
    depth: z$1.ZodNumber;
  }, z$1.core.$strict>;
  plateMm: z$1.ZodObject<{
    width: z$1.ZodNumber;
    depth: z$1.ZodNumber;
  }, z$1.core.$strict>;
  settings: z$1.ZodRecord<z$1.ZodString, z$1.ZodUnknown>;
  cut: z$1.ZodArray<z$1.ZodObject<{
    path: z$1.ZodString;
    total: z$1.ZodNumber;
  }, z$1.core.$strict>>;
}, z$1.core.$strict>;
type MyBaseplateData = z$1.infer<typeof myBaseplateData>;
export declare const readMyBaseplateData: z$1.ZodObject<{
  baseplate: z$1.ZodNullable<z$1.ZodObject<{
    layout: z$1.ZodString;
    grid: z$1.ZodObject<{
      width: z$1.ZodNumber;
      depth: z$1.ZodNumber;
    }, z$1.core.$strict>;
    pitchMm: z$1.ZodObject<{
      x: z$1.ZodNumber;
      y: z$1.ZodNumber;
    }, z$1.core.$strict>;
    drawerMm: z$1.ZodOptional<z$1.ZodObject<{
      width: z$1.ZodNumber;
      depth: z$1.ZodNumber;
    }, z$1.core.$strict>>;
    printBedMm: z$1.ZodObject<{
      width: z$1.ZodNumber;
      depth: z$1.ZodNumber;
    }, z$1.core.$strict>;
    plateMm: z$1.ZodObject<{
      width: z$1.ZodNumber;
      depth: z$1.ZodNumber;
    }, z$1.core.$strict>;
    settings: z$1.ZodRecord<z$1.ZodString, z$1.ZodUnknown>;
    cut: z$1.ZodArray<z$1.ZodObject<{
      path: z$1.ZodString;
      total: z$1.ZodNumber;
    }, z$1.core.$strict>>;
  }, z$1.core.$strict>>;
}, z$1.core.$strict>;
type ReadMyBaseplateData = z$1.infer<typeof readMyBaseplateData>;
export declare function formatMyDesigns(data: MyDesignsData): string;
export declare function formatReadMyDesign(data: ReadMyDesignData): string;
export declare function formatReadMyBaseplate(data: ReadMyBaseplateData): string;
interface StoredDesign {
  readonly id: string;
  readonly modifiedAt: number;
  readonly design: unknown;
}
export declare function listStoredDesigns(total: number, stored: readonly StoredDesign[]): ToolOutput<MyDesignsData>;
export declare function readStoredDesign(stored: StoredDesign | null): ToolOutput<ReadMyDesignData>;
interface StoredFolder {
  readonly id: string;
  readonly modifiedAt: number;
  readonly folder: unknown;
}
/** The path of each folder in `stored`, by its id, for a list that names the folder of an item. */
export declare function folderRefs(stored: readonly StoredFolder[]): Map<string, FolderRef>;
/** The list for `list_my_folders`, in the order of the paths. A path stops at a cycle. */
export declare function listStoredFolders(total: number, stored: readonly StoredFolder[]): ToolOutput<MyFoldersData>;
export declare function readStoredBaseplate(stored: StoredLayout | null): ToolOutput<ReadMyBaseplateData>;
/**
 * A browser act of the app door: the model proposes new baseplate settings
 * for the reader's open layout, the baseplate page previews them, and the
 * reader applies them as one edit that one Undo reverts.
 */
export declare const PROPOSE_BASEPLATE_CHANGES = "propose_baseplate_changes";
declare const settingChange: z$1.ZodObject<{
  path: z$1.ZodString;
  value: z$1.ZodUnknown;
}, z$1.core.$strict>;
type SettingChange = z$1.infer<typeof settingChange>;
export declare const proposeBaseplateChangesInput: z$1.ZodObject<{
  summary: z$1.ZodString;
  set: z$1.ZodArray<z$1.ZodObject<{
    path: z$1.ZodString;
    value: z$1.ZodUnknown;
  }, z$1.core.$strict>>;
}, z$1.core.$strict>;
type ProposeBaseplateChangesInput = z$1.infer<typeof proposeBaseplateChangesInput>;
/** What the browser sends back for baseplate changes that the reader saw. */
export declare const proposeBaseplateChangesData: z$1.ZodDiscriminatedUnion<[z$1.ZodObject<{
  outcome: z$1.ZodLiteral<"applied">;
}, z$1.core.$strict>, z$1.ZodObject<{
  outcome: z$1.ZodLiteral<"refused">;
  path: z$1.ZodNullable<z$1.ZodString>;
  reason: z$1.ZodString;
}, z$1.core.$strict>], "outcome">;
type ProposeBaseplateChangesData = z$1.infer<typeof proposeBaseplateChangesData>;
export declare const BASEPLATE_CHANGES_DECLINED = "The reader chose not to apply these baseplate changes, so the baseplate did not change. Do not propose them again in this answer.";
export declare const BASEPLATE_CHANGES_UNAVAILABLE = "The app could not prepare these baseplate changes: the reader has no layout of their own open, for example a shared preview. Nothing changed.";
export declare function formatProposeBaseplateChanges(data: ProposeBaseplateChangesData, summary: string): string;
/**
 * The app's own checks of the tool on screen, which /check runs in the
 * browser and sends with its question. Each finding is a fixed code with
 * numbers and the reader's names; the server words it, so no text from the
 * browser reaches the model outside a checked field.
 */
declare const CHECK_MODES: readonly ["layout", "designer", "baseplate"];
type CheckMode = (typeof CHECK_MODES)[number];
declare const checkFinding: z$1.ZodObject<{
  code: z$1.ZodEnum<{
    binsOverlap: "binsOverlap";
    binOutOfDrawer: "binOutOfDrawer";
    binTooTall: "binTooTall";
    binsInStash: "binsInStash";
    sizeOutOfRange: "sizeOutOfRange";
    featureUnavailable: "featureUnavailable";
    lidIssue: "lidIssue";
    needsSplit: "needsSplit";
    partOverBed: "partOverBed";
    pieceOverBed: "pieceOverBed";
    plateOverDrawer: "plateOverDrawer";
    pocketsMeet: "pocketsMeet";
    pocketThinWall: "pocketThinWall";
    pocketInWall: "pocketInWall";
    pocketUnderLip: "pocketUnderLip";
    pocketThinFloor: "pocketThinFloor";
    pocketThinIsland: "pocketThinIsland";
    pocketOffFloor: "pocketOffFloor";
    pocketCutShort: "pocketCutShort";
    pocketsUnchecked: "pocketsUnchecked";
    pocketsTooMany: "pocketsTooMany";
  }>;
  severity: z$1.ZodEnum<{
    problem: "problem";
    warning: "warning";
  }>;
  count: z$1.ZodOptional<z$1.ZodNumber>;
  mm: z$1.ZodOptional<z$1.ZodNumber>;
  names: z$1.ZodOptional<z$1.ZodArray<z$1.ZodString>>;
  key: z$1.ZodOptional<z$1.ZodString>;
}, z$1.core.$strict>;
type CheckFinding = z$1.infer<typeof checkFinding>;
/** The guidance for /check, with the findings in fixed words. */
export declare function checkRules(mode: CheckMode, findings: readonly CheckFinding[]): string;
/**
 * A browser act of the app door: the model proposes new settings for the bin
 * design open in the bin designer, or a new design, the designer previews
 * them, and the reader applies them as one designer edit.
 */
export declare const PROPOSE_DESIGN_CHANGES = "propose_design_changes";
export declare const proposeDesignChangesInput: z$1.ZodObject<{
  summary: z$1.ZodString;
  target: z$1.ZodEnum<{
    open: "open";
    new: "new";
  }>;
  name: z$1.ZodOptional<z$1.ZodString>;
  set: z$1.ZodArray<z$1.ZodObject<{
    path: z$1.ZodString;
    value: z$1.ZodUnknown;
  }, z$1.core.$strict>>;
  pockets: z$1.ZodOptional<z$1.ZodArray<z$1.ZodObject<{
    path: z$1.ZodString;
    value: z$1.ZodUnknown;
  }, z$1.core.$strict>>>;
}, z$1.core.$strict>;
type ProposeDesignChangesInput = z$1.infer<typeof proposeDesignChangesInput>;
/** What the browser sends back for design changes that the reader saw. */
export declare const proposeDesignChangesData: z$1.ZodDiscriminatedUnion<[z$1.ZodObject<{
  outcome: z$1.ZodLiteral<"applied">;
  created: z$1.ZodBoolean;
  resized: z$1.ZodNumber;
  unlinked: z$1.ZodNumber;
  pockets: z$1.ZodOptional<z$1.ZodObject<{
    added: z$1.ZodNumber;
    changed: z$1.ZodNumber;
    removed: z$1.ZodNumber;
  }, z$1.core.$strict>>;
}, z$1.core.$strict>, z$1.ZodObject<{
  outcome: z$1.ZodLiteral<"refused">;
  path: z$1.ZodNullable<z$1.ZodString>;
  reason: z$1.ZodString;
}, z$1.core.$strict>], "outcome">;
type ProposeDesignChangesData = z$1.infer<typeof proposeDesignChangesData>;
export declare const DESIGN_CHANGES_DECLINED = "The reader chose not to apply these design changes, so the design did not change. Do not propose them again in this answer.";
export declare const DESIGN_CHANGES_UNAVAILABLE = "The app could not prepare these design changes: no bin design is open in the bin designer. Ask the reader to open the design in Bins, or propose a new design.";
export declare function formatProposeDesignChanges(data: ProposeDesignChangesData, summary: string): string;
/**
 * A browser act of the app door: the model proposes pockets to add, change or
 * remove on the floor of the bin design open in the bin designer, the board
 * shows them as ghost pockets, and the reader applies them as one designer edit.
 */
export declare const PROPOSE_CUTOUT_CHANGES = "propose_cutout_changes";
export declare const proposeCutoutChangesInput: z$1.ZodObject<{
  summary: z$1.ZodString;
  set: z$1.ZodArray<z$1.ZodObject<{
    path: z$1.ZodString;
    value: z$1.ZodUnknown;
  }, z$1.core.$strict>>;
}, z$1.core.$strict>;
type ProposeCutoutChangesInput = z$1.infer<typeof proposeCutoutChangesInput>;
/** What the browser sends back for pocket changes that the reader saw. */
export declare const proposeCutoutChangesData: z$1.ZodDiscriminatedUnion<[z$1.ZodObject<{
  outcome: z$1.ZodLiteral<"applied">;
  added: z$1.ZodNumber;
  changed: z$1.ZodNumber;
  removed: z$1.ZodNumber;
  room: z$1.ZodOptional<z$1.ZodTuple<[z$1.ZodObject<{
    path: z$1.ZodLiteral<"width">;
    value: z$1.ZodNumber;
  }, z$1.core.$strict>, z$1.ZodObject<{
    path: z$1.ZodLiteral<"depth">;
    value: z$1.ZodNumber;
  }, z$1.core.$strict>], null>>;
}, z$1.core.$strict>, z$1.ZodObject<{
  outcome: z$1.ZodLiteral<"refused">;
  path: z$1.ZodNullable<z$1.ZodString>;
  reason: z$1.ZodString;
  room: z$1.ZodOptional<z$1.ZodArray<z$1.ZodUnion<readonly [z$1.ZodObject<{
    path: z$1.ZodEnum<{
      width: "width";
      depth: "depth";
      height: "height";
    }>;
    value: z$1.ZodNumber;
  }, z$1.core.$strict>, z$1.ZodObject<{
    path: z$1.ZodLiteral<"cutoutConfig.topOffset">;
    value: z$1.ZodNumber;
  }, z$1.core.$strict>]>>>;
}, z$1.core.$strict>], "outcome">;
type ProposeCutoutChangesData = z$1.infer<typeof proposeCutoutChangesData>;
export declare const CUTOUT_CHANGES_DECLINED = "The reader chose not to apply these pocket changes, so the design did not change. Do not propose them again in this answer.";
export declare const CUTOUT_CHANGES_UNAVAILABLE = "The app could not prepare these pocket changes: no solid bin design is open in the bin designer. Ask the reader to open the design in Bins.";
export declare function formatProposeCutoutChanges(data: ProposeCutoutChangesData, summary: string): string;
export declare const readMyCutoutsInput: z$1.ZodObject<{}, z$1.core.$strict>;
declare const pocket: z$1.ZodObject<{
  id: z$1.ZodString;
  shape: z$1.ZodEnum<{
    path: "path";
    rectangle: "rectangle";
    circle: "circle";
    slot: "slot";
    polygon: "polygon";
    trapezoid: "trapezoid";
    mesh: "mesh";
    knifeSlot: "knifeSlot";
    text: "text";
  }>;
  x: z$1.ZodNumber;
  y: z$1.ZodNumber;
  width: z$1.ZodNumber;
  depth: z$1.ZodNumber;
  rotation: z$1.ZodNumber;
  cutDepth: z$1.ZodNumber;
  splitDepth: z$1.ZodNullable<z$1.ZodNumber>;
  depthMode: z$1.ZodEnum<{
    fixed: "fixed";
    floor: "floor";
    through: "through";
  }>;
  clearance: z$1.ZodNumber;
  cornerRadius: z$1.ZodOptional<z$1.ZodNumber>;
  chamferWidth: z$1.ZodOptional<z$1.ZodNumber>;
  entryProfile: z$1.ZodOptional<z$1.ZodEnum<{
    chamfer: "chamfer";
    round: "round";
  }>>;
  cradle: z$1.ZodOptional<z$1.ZodLiteral<true>>;
  scoop: z$1.ZodOptional<z$1.ZodNumber>;
  openSides: z$1.ZodOptional<z$1.ZodArray<z$1.ZodObject<{
    side: z$1.ZodEnum<{
      front: "front";
      back: "back";
      left: "left";
      right: "right";
    }>;
    widthMm: z$1.ZodNumber;
    tunnel: z$1.ZodBoolean;
  }, z$1.core.$strict>>>;
  sides: z$1.ZodOptional<z$1.ZodNumber>;
  finger: z$1.ZodOptional<z$1.ZodEnum<{
    curved: "curved";
    flat: "flat";
  }>>;
  keepApart: z$1.ZodOptional<z$1.ZodBoolean>;
  leanDeg: z$1.ZodNumber;
  taper: z$1.ZodNullable<z$1.ZodNumber>;
  label: z$1.ZodString;
  group: z$1.ZodNullable<z$1.ZodString>;
  uncut: z$1.ZodNullable<z$1.ZodEnum<{
    hidden: "hidden";
    caption: "caption";
    noSize: "noSize";
    noFill: "noFill";
    noModel: "noModel";
  }>>;
  repeat: z$1.ZodNullable<z$1.ZodObject<{
    index: z$1.ZodNumber;
    of: z$1.ZodNumber;
  }, z$1.core.$strict>>;
  groupOp: z$1.ZodNullable<z$1.ZodEnum<{
    union: "union";
    subtract: "subtract";
    intersect: "intersect";
    exclude: "exclude";
  }>>;
  front: z$1.ZodBoolean;
}, z$1.core.$strict>;
type PocketSummary = z$1.infer<typeof pocket>;
declare const myCutoutsData: z$1.ZodObject<{
  design: z$1.ZodString;
  floorMm: z$1.ZodObject<{
    width: z$1.ZodNumber;
    depth: z$1.ZodNumber;
  }, z$1.core.$strict>;
  fillMm: z$1.ZodNullable<z$1.ZodNumber>;
  shapedFloor: z$1.ZodBoolean;
  total: z$1.ZodNumber;
  pockets: z$1.ZodArray<z$1.ZodObject<{
    id: z$1.ZodString;
    shape: z$1.ZodEnum<{
      path: "path";
      rectangle: "rectangle";
      circle: "circle";
      slot: "slot";
      polygon: "polygon";
      trapezoid: "trapezoid";
      mesh: "mesh";
      knifeSlot: "knifeSlot";
      text: "text";
    }>;
    x: z$1.ZodNumber;
    y: z$1.ZodNumber;
    width: z$1.ZodNumber;
    depth: z$1.ZodNumber;
    rotation: z$1.ZodNumber;
    cutDepth: z$1.ZodNumber;
    splitDepth: z$1.ZodNullable<z$1.ZodNumber>;
    depthMode: z$1.ZodEnum<{
      fixed: "fixed";
      floor: "floor";
      through: "through";
    }>;
    clearance: z$1.ZodNumber;
    cornerRadius: z$1.ZodOptional<z$1.ZodNumber>;
    chamferWidth: z$1.ZodOptional<z$1.ZodNumber>;
    entryProfile: z$1.ZodOptional<z$1.ZodEnum<{
      chamfer: "chamfer";
      round: "round";
    }>>;
    cradle: z$1.ZodOptional<z$1.ZodLiteral<true>>;
    scoop: z$1.ZodOptional<z$1.ZodNumber>;
    openSides: z$1.ZodOptional<z$1.ZodArray<z$1.ZodObject<{
      side: z$1.ZodEnum<{
        front: "front";
        back: "back";
        left: "left";
        right: "right";
      }>;
      widthMm: z$1.ZodNumber;
      tunnel: z$1.ZodBoolean;
    }, z$1.core.$strict>>>;
    sides: z$1.ZodOptional<z$1.ZodNumber>;
    finger: z$1.ZodOptional<z$1.ZodEnum<{
      curved: "curved";
      flat: "flat";
    }>>;
    keepApart: z$1.ZodOptional<z$1.ZodBoolean>;
    leanDeg: z$1.ZodNumber;
    taper: z$1.ZodNullable<z$1.ZodNumber>;
    label: z$1.ZodString;
    group: z$1.ZodNullable<z$1.ZodString>;
    uncut: z$1.ZodNullable<z$1.ZodEnum<{
      hidden: "hidden";
      caption: "caption";
      noSize: "noSize";
      noFill: "noFill";
      noModel: "noModel";
    }>>;
    repeat: z$1.ZodNullable<z$1.ZodObject<{
      index: z$1.ZodNumber;
      of: z$1.ZodNumber;
    }, z$1.core.$strict>>;
    groupOp: z$1.ZodNullable<z$1.ZodEnum<{
      union: "union";
      subtract: "subtract";
      intersect: "intersect";
      exclude: "exclude";
    }>>;
    front: z$1.ZodBoolean;
  }, z$1.core.$strict>>;
}, z$1.core.$strict>;
type MyCutoutsData = z$1.infer<typeof myCutoutsData>;
export declare const readMyCutoutsData: z$1.ZodObject<{
  cutouts: z$1.ZodNullable<z$1.ZodObject<{
    design: z$1.ZodString;
    floorMm: z$1.ZodObject<{
      width: z$1.ZodNumber;
      depth: z$1.ZodNumber;
    }, z$1.core.$strict>;
    fillMm: z$1.ZodNullable<z$1.ZodNumber>;
    shapedFloor: z$1.ZodBoolean;
    total: z$1.ZodNumber;
    pockets: z$1.ZodArray<z$1.ZodObject<{
      id: z$1.ZodString;
      shape: z$1.ZodEnum<{
        path: "path";
        rectangle: "rectangle";
        circle: "circle";
        slot: "slot";
        polygon: "polygon";
        trapezoid: "trapezoid";
        mesh: "mesh";
        knifeSlot: "knifeSlot";
        text: "text";
      }>;
      x: z$1.ZodNumber;
      y: z$1.ZodNumber;
      width: z$1.ZodNumber;
      depth: z$1.ZodNumber;
      rotation: z$1.ZodNumber;
      cutDepth: z$1.ZodNumber;
      splitDepth: z$1.ZodNullable<z$1.ZodNumber>;
      depthMode: z$1.ZodEnum<{
        fixed: "fixed";
        floor: "floor";
        through: "through";
      }>;
      clearance: z$1.ZodNumber;
      cornerRadius: z$1.ZodOptional<z$1.ZodNumber>;
      chamferWidth: z$1.ZodOptional<z$1.ZodNumber>;
      entryProfile: z$1.ZodOptional<z$1.ZodEnum<{
        chamfer: "chamfer";
        round: "round";
      }>>;
      cradle: z$1.ZodOptional<z$1.ZodLiteral<true>>;
      scoop: z$1.ZodOptional<z$1.ZodNumber>;
      openSides: z$1.ZodOptional<z$1.ZodArray<z$1.ZodObject<{
        side: z$1.ZodEnum<{
          front: "front";
          back: "back";
          left: "left";
          right: "right";
        }>;
        widthMm: z$1.ZodNumber;
        tunnel: z$1.ZodBoolean;
      }, z$1.core.$strict>>>;
      sides: z$1.ZodOptional<z$1.ZodNumber>;
      finger: z$1.ZodOptional<z$1.ZodEnum<{
        curved: "curved";
        flat: "flat";
      }>>;
      keepApart: z$1.ZodOptional<z$1.ZodBoolean>;
      leanDeg: z$1.ZodNumber;
      taper: z$1.ZodNullable<z$1.ZodNumber>;
      label: z$1.ZodString;
      group: z$1.ZodNullable<z$1.ZodString>;
      uncut: z$1.ZodNullable<z$1.ZodEnum<{
        hidden: "hidden";
        caption: "caption";
        noSize: "noSize";
        noFill: "noFill";
        noModel: "noModel";
      }>>;
      repeat: z$1.ZodNullable<z$1.ZodObject<{
        index: z$1.ZodNumber;
        of: z$1.ZodNumber;
      }, z$1.core.$strict>>;
      groupOp: z$1.ZodNullable<z$1.ZodEnum<{
        union: "union";
        subtract: "subtract";
        intersect: "intersect";
        exclude: "exclude";
      }>>;
      front: z$1.ZodBoolean;
    }, z$1.core.$strict>>;
  }, z$1.core.$strict>>;
  missing: z$1.ZodNullable<z$1.ZodEnum<{
    notOpen: "notOpen";
    notBin: "notBin";
    notSolid: "notSolid";
  }>>;
}, z$1.core.$strict>;
type ReadMyCutoutsData = z$1.infer<typeof readMyCutoutsData>;
export declare function formatReadMyCutouts(data: ReadMyCutoutsData): string;
export declare const splitPlanInput: z$1.ZodObject<{
  grid: z$1.ZodObject<{
    width: z$1.ZodNumber;
    depth: z$1.ZodNumber;
  }, z$1.core.$strict>;
  bed: z$1.ZodObject<{
    width: z$1.ZodNumber;
    depth: z$1.ZodOptional<z$1.ZodNumber>;
    unit: z$1.ZodEnum<{
      mm: "mm";
      in: "in";
      cm: "cm";
    }>;
  }, z$1.core.$strict>;
}, z$1.core.$strict>;
type SplitPlanInput = z$1.infer<typeof splitPlanInput>;
export declare const binSizeForInput: z$1.ZodObject<{
  labels: z$1.ZodArray<z$1.ZodString>;
}, z$1.core.$strict>;
type BinSizeForInput = z$1.infer<typeof binSizeForInput>;
export declare const printEstimateInput: z$1.ZodObject<{
  bins: z$1.ZodArray<z$1.ZodObject<{
    label: z$1.ZodOptional<z$1.ZodString>;
    width: z$1.ZodNumber;
    depth: z$1.ZodNumber;
    height: z$1.ZodNumber;
    count: z$1.ZodOptional<z$1.ZodNumber>;
  }, z$1.core.$strict>>;
  printer: z$1.ZodOptional<z$1.ZodObject<{
    nozzleMm: z$1.ZodOptional<z$1.ZodNumber>;
    layerHeightMm: z$1.ZodOptional<z$1.ZodNumber>;
    infillPercent: z$1.ZodOptional<z$1.ZodNumber>;
    filamentCostPerKg: z$1.ZodOptional<z$1.ZodNumber>;
  }, z$1.core.$strict>>;
}, z$1.core.$strict>;
type PrintEstimateInput = z$1.infer<typeof printEstimateInput>;
/**
 * A task command from the app panel's command menu. The panel parses what
 * the reader typed and sends this with the question; the server words fixed
 * guidance for it after the question, and signs it into the turn.
 */
declare const planCommand: z$1.ZodObject<{
  name: z$1.ZodLiteral<"plan">;
  width: z$1.ZodNumber;
  depth: z$1.ZodNumber;
  unit: z$1.ZodEnum<{
    mm: "mm";
    in: "in";
    cm: "cm";
    u: "u";
  }>;
  holds: z$1.ZodOptional<z$1.ZodString>;
}, z$1.core.$strict>;
/** /check: the app's own checks of the tool on screen, as findings that the server words. */
declare const checkCommand: z$1.ZodObject<{
  name: z$1.ZodLiteral<"check">;
  mode: z$1.ZodEnum<{
    layout: "layout";
    designer: "designer";
    baseplate: "baseplate";
  }>;
  findings: z$1.ZodArray<z$1.ZodObject<{
    code: z$1.ZodEnum<{
      binsOverlap: "binsOverlap";
      binOutOfDrawer: "binOutOfDrawer";
      binTooTall: "binTooTall";
      binsInStash: "binsInStash";
      sizeOutOfRange: "sizeOutOfRange";
      featureUnavailable: "featureUnavailable";
      lidIssue: "lidIssue";
      needsSplit: "needsSplit";
      partOverBed: "partOverBed";
      pieceOverBed: "pieceOverBed";
      plateOverDrawer: "plateOverDrawer";
      pocketsMeet: "pocketsMeet";
      pocketThinWall: "pocketThinWall";
      pocketInWall: "pocketInWall";
      pocketUnderLip: "pocketUnderLip";
      pocketThinFloor: "pocketThinFloor";
      pocketThinIsland: "pocketThinIsland";
      pocketOffFloor: "pocketOffFloor";
      pocketCutShort: "pocketCutShort";
      pocketsUnchecked: "pocketsUnchecked";
      pocketsTooMany: "pocketsTooMany";
    }>;
    severity: z$1.ZodEnum<{
      problem: "problem";
      warning: "warning";
    }>;
    count: z$1.ZodOptional<z$1.ZodNumber>;
    mm: z$1.ZodOptional<z$1.ZodNumber>;
    names: z$1.ZodOptional<z$1.ZodArray<z$1.ZodString>>;
    key: z$1.ZodOptional<z$1.ZodString>;
  }, z$1.core.$strict>>;
}, z$1.core.$strict>;
export declare const askCommand: z$1.ZodUnion<readonly [z$1.ZodObject<{
  name: z$1.ZodLiteral<"plan">;
  width: z$1.ZodNumber;
  depth: z$1.ZodNumber;
  unit: z$1.ZodEnum<{
    mm: "mm";
    in: "in";
    cm: "cm";
    u: "u";
  }>;
  holds: z$1.ZodOptional<z$1.ZodString>;
}, z$1.core.$strict>, z$1.ZodObject<{
  name: z$1.ZodLiteral<"check">;
  mode: z$1.ZodEnum<{
    layout: "layout";
    designer: "designer";
    baseplate: "baseplate";
  }>;
  findings: z$1.ZodArray<z$1.ZodObject<{
    code: z$1.ZodEnum<{
      binsOverlap: "binsOverlap";
      binOutOfDrawer: "binOutOfDrawer";
      binTooTall: "binTooTall";
      binsInStash: "binsInStash";
      sizeOutOfRange: "sizeOutOfRange";
      featureUnavailable: "featureUnavailable";
      lidIssue: "lidIssue";
      needsSplit: "needsSplit";
      partOverBed: "partOverBed";
      pieceOverBed: "pieceOverBed";
      plateOverDrawer: "plateOverDrawer";
      pocketsMeet: "pocketsMeet";
      pocketThinWall: "pocketThinWall";
      pocketInWall: "pocketInWall";
      pocketUnderLip: "pocketUnderLip";
      pocketThinFloor: "pocketThinFloor";
      pocketThinIsland: "pocketThinIsland";
      pocketOffFloor: "pocketOffFloor";
      pocketCutShort: "pocketCutShort";
      pocketsUnchecked: "pocketsUnchecked";
      pocketsTooMany: "pocketsTooMany";
    }>;
    severity: z$1.ZodEnum<{
      problem: "problem";
      warning: "warning";
    }>;
    count: z$1.ZodOptional<z$1.ZodNumber>;
    mm: z$1.ZodOptional<z$1.ZodNumber>;
    names: z$1.ZodOptional<z$1.ZodArray<z$1.ZodString>>;
    key: z$1.ZodOptional<z$1.ZodString>;
  }, z$1.core.$strict>>;
}, z$1.core.$strict>, z$1.ZodObject<{
  name: z$1.ZodLiteral<"arrange">;
}, z$1.core.$strict>, z$1.ZodObject<{
  name: z$1.ZodLiteral<"smooth">;
}, z$1.core.$strict>]>;
type AskCommand = z$1.infer<typeof askCommand>;
type PlanCommand = z$1.infer<typeof planCommand>;
type CheckCommand = z$1.infer<typeof checkCommand>;
/** Longest edge, in pixels, a model takes in without scaling the photo itself. */
export declare const PHOTO_MAX_EDGE_PX = 1568;
/** The encoded photo stays under this many bytes. */
export declare const PHOTO_MAX_BYTES = 1500000;
/**
 * The picture's size from its frame header, read from the header alone, so
 * the first bytes of a file are enough. Null for bytes that are not a JPEG,
 * or with no frame before the scan.
 */
export declare function jpegSize(bytes: Uint8Array): {
  width: number;
  height: number;
} | null;
/**
 * A browser act: the model proposes edits to the reader's open layout, the
 * panel previews them on that layout, and the reader applies them as one
 * edit that one Undo reverts. On the docs, the panel opens them in the app
 * with a `#changes=` link instead. The browser adds the layout id and
 * revision, so the model never writes them.
 */
export declare const PROPOSE_CHANGES = "propose_changes";
export declare const proposeChangesInput: z$1.ZodObject<{
  summary: z$1.ZodString;
  ops: z$1.ZodArray<z$1.ZodDiscriminatedUnion<[z$1.ZodObject<{
    label: z$1.ZodOptional<z$1.ZodString>;
    category: z$1.ZodOptional<z$1.ZodUnion<readonly [z$1.ZodObject<{
      id: z$1.ZodString;
    }, z$1.core.$strict>, z$1.ZodObject<{
      ref: z$1.ZodString;
    }, z$1.core.$strict>]>>;
    items: z$1.ZodOptional<z$1.ZodArray<z$1.ZodString>>;
    width: z$1.ZodNumber;
    depth: z$1.ZodNumber;
    height: z$1.ZodNumber;
    x: z$1.ZodNumber;
    y: z$1.ZodNumber;
    op: z$1.ZodLiteral<"addBin">;
    ref: z$1.ZodOptional<z$1.ZodString>;
    layer: z$1.ZodUnion<readonly [z$1.ZodObject<{
      id: z$1.ZodString;
    }, z$1.core.$strict>, z$1.ZodObject<{
      ref: z$1.ZodString;
    }, z$1.core.$strict>]>;
  }, z$1.core.$strict>, z$1.ZodObject<{
    op: z$1.ZodLiteral<"updateBin">;
    bin: z$1.ZodUnion<readonly [z$1.ZodObject<{
      id: z$1.ZodString;
    }, z$1.core.$strict>, z$1.ZodObject<{
      ref: z$1.ZodString;
    }, z$1.core.$strict>]>;
    set: z$1.ZodObject<{
      label: z$1.ZodOptional<z$1.ZodString>;
      category: z$1.ZodOptional<z$1.ZodUnion<readonly [z$1.ZodObject<{
        id: z$1.ZodString;
      }, z$1.core.$strict>, z$1.ZodObject<{
        ref: z$1.ZodString;
      }, z$1.core.$strict>]>>;
      items: z$1.ZodOptional<z$1.ZodArray<z$1.ZodString>>;
      width: z$1.ZodOptional<z$1.ZodNumber>;
      depth: z$1.ZodOptional<z$1.ZodNumber>;
      height: z$1.ZodOptional<z$1.ZodNumber>;
    }, z$1.core.$strict>;
  }, z$1.core.$strict>, z$1.ZodObject<{
    x: z$1.ZodNumber;
    y: z$1.ZodNumber;
    op: z$1.ZodLiteral<"moveBin">;
    bin: z$1.ZodUnion<readonly [z$1.ZodObject<{
      id: z$1.ZodString;
    }, z$1.core.$strict>, z$1.ZodObject<{
      ref: z$1.ZodString;
    }, z$1.core.$strict>]>;
    layer: z$1.ZodUnion<readonly [z$1.ZodObject<{
      id: z$1.ZodString;
    }, z$1.core.$strict>, z$1.ZodObject<{
      ref: z$1.ZodString;
    }, z$1.core.$strict>]>;
  }, z$1.core.$strict>, z$1.ZodObject<{
    op: z$1.ZodLiteral<"stashBin">;
    bin: z$1.ZodUnion<readonly [z$1.ZodObject<{
      id: z$1.ZodString;
    }, z$1.core.$strict>, z$1.ZodObject<{
      ref: z$1.ZodString;
    }, z$1.core.$strict>]>;
  }, z$1.core.$strict>, z$1.ZodObject<{
    op: z$1.ZodLiteral<"deleteBin">;
    bin: z$1.ZodUnion<readonly [z$1.ZodObject<{
      id: z$1.ZodString;
    }, z$1.core.$strict>, z$1.ZodObject<{
      ref: z$1.ZodString;
    }, z$1.core.$strict>]>;
  }, z$1.core.$strict>, z$1.ZodObject<{
    op: z$1.ZodLiteral<"addCategory">;
    ref: z$1.ZodString;
    name: z$1.ZodString;
  }, z$1.core.$strict>, z$1.ZodObject<{
    op: z$1.ZodLiteral<"addLayer">;
    ref: z$1.ZodString;
  }, z$1.core.$strict>], "op">>;
}, z$1.core.$strict>;
type ProposeChangesInput = z$1.infer<typeof proposeChangesInput>;
/** What the browser sends back for a proposal that the reader saw. */
export declare const proposeChangesData: z$1.ZodDiscriminatedUnion<[z$1.ZodObject<{
  outcome: z$1.ZodLiteral<"applied">;
  added: z$1.ZodRecord<z$1.ZodString, z$1.ZodString>;
}, z$1.core.$strict>, z$1.ZodObject<{
  outcome: z$1.ZodLiteral<"opened">;
}, z$1.core.$strict>, z$1.ZodObject<{
  outcome: z$1.ZodLiteral<"refused">;
  change: z$1.ZodNullable<z$1.ZodNumber>;
  reason: z$1.ZodString;
}, z$1.core.$strict>], "outcome">;
type ProposeChangesData = z$1.infer<typeof proposeChangesData>;
export declare const CHANGES_DECLINED = "The reader chose not to apply these changes, so the layout did not change. Do not propose them again in this answer.";
export declare const CHANGES_UNAVAILABLE = "The app could not preview these changes: the reader has no layout of their own open, for example a shared preview. Nothing changed.";
export declare function formatProposeChanges(data: ProposeChangesData, summary: string): string;
export declare const baseplateSetupInput: z$1.ZodObject<{
  name: z$1.ZodOptional<z$1.ZodString>;
  drawer: z$1.ZodOptional<z$1.ZodObject<{
    width: z$1.ZodNumber;
    depth: z$1.ZodNumber;
    unit: z$1.ZodEnum<{
      mm: "mm";
      in: "in";
      cm: "cm";
    }>;
  }, z$1.core.$strict>>;
  grid: z$1.ZodOptional<z$1.ZodObject<{
    width: z$1.ZodNumber;
    depth: z$1.ZodNumber;
  }, z$1.core.$strict>>;
  bed: z$1.ZodOptional<z$1.ZodObject<{
    width: z$1.ZodNumber;
    depth: z$1.ZodOptional<z$1.ZodNumber>;
    unit: z$1.ZodEnum<{
      mm: "mm";
      in: "in";
      cm: "cm";
    }>;
  }, z$1.core.$strict>>;
  set: z$1.ZodDefault<z$1.ZodArray<z$1.ZodObject<{
    path: z$1.ZodString;
    value: z$1.ZodUnknown;
  }, z$1.core.$strict>>>;
}, z$1.core.$strict>;
type BaseplateSetupInput = z$1.infer<typeof baseplateSetupInput>;
export declare const baseplateSetupData: z$1.ZodObject<{
  name: z$1.ZodString;
  grid: z$1.ZodObject<{
    width: z$1.ZodNumber;
    depth: z$1.ZodNumber;
  }, z$1.core.$strip>;
  drawerMm: z$1.ZodOptional<z$1.ZodObject<{
    width: z$1.ZodNumber;
    depth: z$1.ZodNumber;
  }, z$1.core.$strip>>;
  plateMm: z$1.ZodObject<{
    width: z$1.ZodNumber;
    depth: z$1.ZodNumber;
  }, z$1.core.$strip>;
  overDrawerMm: z$1.ZodNumber;
  bedMm: z$1.ZodObject<{
    width: z$1.ZodNumber;
    depth: z$1.ZodNumber;
  }, z$1.core.$strip>;
  outcome: z$1.ZodEnum<{
    "one-piece": "one-piece";
    split: "split";
    "no-fit": "no-fit";
  }>;
  pieces: z$1.ZodArray<z$1.ZodObject<{
    label: z$1.ZodString;
    widthUnits: z$1.ZodNumber;
    depthUnits: z$1.ZodNumber;
  }, z$1.core.$strip>>;
  columns: z$1.ZodNumber;
  rows: z$1.ZodNumber;
  bedLoads: z$1.ZodNumber;
  overBed: z$1.ZodArray<z$1.ZodObject<{
    label: z$1.ZodString;
    overWidthMm: z$1.ZodNumber;
    overDepthMm: z$1.ZodNumber;
  }, z$1.core.$strip>>;
  changes: z$1.ZodArray<z$1.ZodObject<{
    path: z$1.ZodString;
    from: z$1.ZodUnknown;
    to: z$1.ZodUnknown;
  }, z$1.core.$strip>>;
  settings: z$1.ZodRecord<z$1.ZodString, z$1.ZodUnknown>;
  link: z$1.ZodString;
}, z$1.core.$strip>;
type BaseplateSetupData = z$1.infer<typeof baseplateSetupData>;
export declare const designBinInput: z$1.ZodObject<{
  name: z$1.ZodString;
  set: z$1.ZodDefault<z$1.ZodArray<z$1.ZodObject<{
    path: z$1.ZodString;
    value: z$1.ZodUnknown;
  }, z$1.core.$strict>>>;
  toolSet: z$1.ZodOptional<z$1.ZodObject<{
    family: z$1.ZodEnum<{
      combinationWrench: "combinationWrench";
      hexKey: "hexKey";
    }>;
    units: z$1.ZodEnum<{
      metric: "metric";
      sae: "sae";
    }>;
    sizes: z$1.ZodArray<z$1.ZodString>;
    clearanceMm: z$1.ZodOptional<z$1.ZodNumber>;
    labelSizeMm: z$1.ZodOptional<z$1.ZodUnion<readonly [z$1.ZodLiteral<0>, z$1.ZodNumber]>>;
    fingerChannel: z$1.ZodOptional<z$1.ZodBoolean>;
  }, z$1.core.$strict>>;
  pockets: z$1.ZodOptional<z$1.ZodArray<z$1.ZodObject<{
    path: z$1.ZodString;
    value: z$1.ZodUnknown;
  }, z$1.core.$strict>>>;
  listPockets: z$1.ZodOptional<z$1.ZodBoolean>;
  base: z$1.ZodOptional<z$1.ZodString>;
  bed: z$1.ZodOptional<z$1.ZodObject<{
    width: z$1.ZodNumber;
    depth: z$1.ZodOptional<z$1.ZodNumber>;
    unit: z$1.ZodEnum<{
      mm: "mm";
      in: "in";
      cm: "cm";
    }>;
  }, z$1.core.$strict>>;
  exportFormat: z$1.ZodOptional<z$1.ZodEnum<{
    stl: "stl";
    "3mf": "3mf";
    step: "step";
  }>>;
}, z$1.core.$strict>;
type DesignBinInput = z$1.infer<typeof designBinInput>;
export declare const designBinData: z$1.ZodObject<{
  name: z$1.ZodString;
  size: z$1.ZodObject<{
    width: z$1.ZodNumber;
    depth: z$1.ZodNumber;
    height: z$1.ZodNumber;
    widthMm: z$1.ZodNumber;
    depthMm: z$1.ZodNumber;
    heightMm: z$1.ZodNumber;
  }, z$1.core.$strip>;
  changes: z$1.ZodArray<z$1.ZodObject<{
    path: z$1.ZodString;
    from: z$1.ZodUnknown;
    to: z$1.ZodUnknown;
  }, z$1.core.$strip>>;
  settings: z$1.ZodRecord<z$1.ZodString, z$1.ZodUnknown>;
  toolSet: z$1.ZodOptional<z$1.ZodObject<{
    id: z$1.ZodString;
    pockets: z$1.ZodNumber;
    fingerChannel: z$1.ZodBoolean;
  }, z$1.core.$strip>>;
  floor: z$1.ZodOptional<z$1.ZodObject<{
    pockets: z$1.ZodArray<z$1.ZodObject<{
      id: z$1.ZodString;
      shape: z$1.ZodEnum<{
        path: "path";
        rectangle: "rectangle";
        circle: "circle";
        slot: "slot";
        polygon: "polygon";
        trapezoid: "trapezoid";
        mesh: "mesh";
        knifeSlot: "knifeSlot";
        text: "text";
      }>;
      x: z$1.ZodNumber;
      y: z$1.ZodNumber;
      width: z$1.ZodNumber;
      depth: z$1.ZodNumber;
      rotation: z$1.ZodNumber;
      cutDepth: z$1.ZodNumber;
      splitDepth: z$1.ZodNullable<z$1.ZodNumber>;
      depthMode: z$1.ZodEnum<{
        fixed: "fixed";
        floor: "floor";
        through: "through";
      }>;
      clearance: z$1.ZodNumber;
      cornerRadius: z$1.ZodOptional<z$1.ZodNumber>;
      chamferWidth: z$1.ZodOptional<z$1.ZodNumber>;
      entryProfile: z$1.ZodOptional<z$1.ZodEnum<{
        chamfer: "chamfer";
        round: "round";
      }>>;
      cradle: z$1.ZodOptional<z$1.ZodLiteral<true>>;
      scoop: z$1.ZodOptional<z$1.ZodNumber>;
      openSides: z$1.ZodOptional<z$1.ZodArray<z$1.ZodObject<{
        side: z$1.ZodEnum<{
          front: "front";
          back: "back";
          left: "left";
          right: "right";
        }>;
        widthMm: z$1.ZodNumber;
        tunnel: z$1.ZodBoolean;
      }, z$1.core.$strict>>>;
      sides: z$1.ZodOptional<z$1.ZodNumber>;
      finger: z$1.ZodOptional<z$1.ZodEnum<{
        curved: "curved";
        flat: "flat";
      }>>;
      keepApart: z$1.ZodOptional<z$1.ZodBoolean>;
      leanDeg: z$1.ZodNumber;
      taper: z$1.ZodNullable<z$1.ZodNumber>;
      label: z$1.ZodString;
      group: z$1.ZodNullable<z$1.ZodString>;
      uncut: z$1.ZodNullable<z$1.ZodEnum<{
        hidden: "hidden";
        caption: "caption";
        noSize: "noSize";
        noFill: "noFill";
        noModel: "noModel";
      }>>;
      repeat: z$1.ZodNullable<z$1.ZodObject<{
        index: z$1.ZodNumber;
        of: z$1.ZodNumber;
      }, z$1.core.$strict>>;
      groupOp: z$1.ZodNullable<z$1.ZodEnum<{
        union: "union";
        subtract: "subtract";
        intersect: "intersect";
        exclude: "exclude";
      }>>;
      front: z$1.ZodBoolean;
    }, z$1.core.$strict>>;
    total: z$1.ZodNumber;
    floorMm: z$1.ZodObject<{
      width: z$1.ZodNumber;
      depth: z$1.ZodNumber;
    }, z$1.core.$strict>;
    fillMm: z$1.ZodNullable<z$1.ZodNumber>;
    shapedFloor: z$1.ZodBoolean;
    added: z$1.ZodNumber;
    changed: z$1.ZodNumber;
    removed: z$1.ZodNumber;
    room: z$1.ZodOptional<z$1.ZodArray<z$1.ZodUnion<readonly [z$1.ZodObject<{
      path: z$1.ZodEnum<{
        width: "width";
        depth: "depth";
        height: "height";
      }>;
      value: z$1.ZodNumber;
    }, z$1.core.$strict>, z$1.ZodObject<{
      path: z$1.ZodLiteral<"cutoutConfig.topOffset">;
      value: z$1.ZodNumber;
    }, z$1.core.$strict>]>>>;
  }, z$1.core.$strict>>;
  bedMm: z$1.ZodObject<{
    width: z$1.ZodNumber;
    depth: z$1.ZodNumber;
  }, z$1.core.$strip>;
  findings: z$1.ZodArray<z$1.ZodObject<{
    code: z$1.ZodEnum<{
      binsOverlap: "binsOverlap";
      binOutOfDrawer: "binOutOfDrawer";
      binTooTall: "binTooTall";
      binsInStash: "binsInStash";
      sizeOutOfRange: "sizeOutOfRange";
      featureUnavailable: "featureUnavailable";
      lidIssue: "lidIssue";
      needsSplit: "needsSplit";
      partOverBed: "partOverBed";
      pieceOverBed: "pieceOverBed";
      plateOverDrawer: "plateOverDrawer";
      pocketsMeet: "pocketsMeet";
      pocketThinWall: "pocketThinWall";
      pocketInWall: "pocketInWall";
      pocketUnderLip: "pocketUnderLip";
      pocketThinFloor: "pocketThinFloor";
      pocketThinIsland: "pocketThinIsland";
      pocketOffFloor: "pocketOffFloor";
      pocketCutShort: "pocketCutShort";
      pocketsUnchecked: "pocketsUnchecked";
      pocketsTooMany: "pocketsTooMany";
    }>;
    severity: z$1.ZodEnum<{
      problem: "problem";
      warning: "warning";
    }>;
    count: z$1.ZodOptional<z$1.ZodNumber>;
    mm: z$1.ZodOptional<z$1.ZodNumber>;
    names: z$1.ZodOptional<z$1.ZodArray<z$1.ZodString>>;
    key: z$1.ZodOptional<z$1.ZodString>;
    text: z$1.ZodString;
  }, z$1.core.$strict>>;
  link: z$1.ZodString;
  exportLink: z$1.ZodOptional<z$1.ZodString>;
}, z$1.core.$strip>;
type DesignBinData = z$1.infer<typeof designBinData>;
export declare const savedDesignData: z$1.ZodObject<{
  designId: z$1.ZodString;
  design: z$1.ZodObject<{
    name: z$1.ZodString;
    size: z$1.ZodObject<{
      width: z$1.ZodNumber;
      depth: z$1.ZodNumber;
      height: z$1.ZodNumber;
      widthMm: z$1.ZodNumber;
      depthMm: z$1.ZodNumber;
      heightMm: z$1.ZodNumber;
    }, z$1.core.$strip>;
    changes: z$1.ZodArray<z$1.ZodObject<{
      path: z$1.ZodString;
      from: z$1.ZodUnknown;
      to: z$1.ZodUnknown;
    }, z$1.core.$strip>>;
    settings: z$1.ZodRecord<z$1.ZodString, z$1.ZodUnknown>;
    toolSet: z$1.ZodOptional<z$1.ZodObject<{
      id: z$1.ZodString;
      pockets: z$1.ZodNumber;
      fingerChannel: z$1.ZodBoolean;
    }, z$1.core.$strip>>;
    floor: z$1.ZodOptional<z$1.ZodObject<{
      pockets: z$1.ZodArray<z$1.ZodObject<{
        id: z$1.ZodString;
        shape: z$1.ZodEnum<{
          path: "path";
          rectangle: "rectangle";
          circle: "circle";
          slot: "slot";
          polygon: "polygon";
          trapezoid: "trapezoid";
          mesh: "mesh";
          knifeSlot: "knifeSlot";
          text: "text";
        }>;
        x: z$1.ZodNumber;
        y: z$1.ZodNumber;
        width: z$1.ZodNumber;
        depth: z$1.ZodNumber;
        rotation: z$1.ZodNumber;
        cutDepth: z$1.ZodNumber;
        splitDepth: z$1.ZodNullable<z$1.ZodNumber>;
        depthMode: z$1.ZodEnum<{
          fixed: "fixed";
          floor: "floor";
          through: "through";
        }>;
        clearance: z$1.ZodNumber;
        cornerRadius: z$1.ZodOptional<z$1.ZodNumber>;
        chamferWidth: z$1.ZodOptional<z$1.ZodNumber>;
        entryProfile: z$1.ZodOptional<z$1.ZodEnum<{
          chamfer: "chamfer";
          round: "round";
        }>>;
        cradle: z$1.ZodOptional<z$1.ZodLiteral<true>>;
        scoop: z$1.ZodOptional<z$1.ZodNumber>;
        openSides: z$1.ZodOptional<z$1.ZodArray<z$1.ZodObject<{
          side: z$1.ZodEnum<{
            front: "front";
            back: "back";
            left: "left";
            right: "right";
          }>;
          widthMm: z$1.ZodNumber;
          tunnel: z$1.ZodBoolean;
        }, z$1.core.$strict>>>;
        sides: z$1.ZodOptional<z$1.ZodNumber>;
        finger: z$1.ZodOptional<z$1.ZodEnum<{
          curved: "curved";
          flat: "flat";
        }>>;
        keepApart: z$1.ZodOptional<z$1.ZodBoolean>;
        leanDeg: z$1.ZodNumber;
        taper: z$1.ZodNullable<z$1.ZodNumber>;
        label: z$1.ZodString;
        group: z$1.ZodNullable<z$1.ZodString>;
        uncut: z$1.ZodNullable<z$1.ZodEnum<{
          hidden: "hidden";
          caption: "caption";
          noSize: "noSize";
          noFill: "noFill";
          noModel: "noModel";
        }>>;
        repeat: z$1.ZodNullable<z$1.ZodObject<{
          index: z$1.ZodNumber;
          of: z$1.ZodNumber;
        }, z$1.core.$strict>>;
        groupOp: z$1.ZodNullable<z$1.ZodEnum<{
          union: "union";
          subtract: "subtract";
          intersect: "intersect";
          exclude: "exclude";
        }>>;
        front: z$1.ZodBoolean;
      }, z$1.core.$strict>>;
      total: z$1.ZodNumber;
      floorMm: z$1.ZodObject<{
        width: z$1.ZodNumber;
        depth: z$1.ZodNumber;
      }, z$1.core.$strict>;
      fillMm: z$1.ZodNullable<z$1.ZodNumber>;
      shapedFloor: z$1.ZodBoolean;
      added: z$1.ZodNumber;
      changed: z$1.ZodNumber;
      removed: z$1.ZodNumber;
      room: z$1.ZodOptional<z$1.ZodArray<z$1.ZodUnion<readonly [z$1.ZodObject<{
        path: z$1.ZodEnum<{
          width: "width";
          depth: "depth";
          height: "height";
        }>;
        value: z$1.ZodNumber;
      }, z$1.core.$strict>, z$1.ZodObject<{
        path: z$1.ZodLiteral<"cutoutConfig.topOffset">;
        value: z$1.ZodNumber;
      }, z$1.core.$strict>]>>>;
    }, z$1.core.$strict>>;
    bedMm: z$1.ZodObject<{
      width: z$1.ZodNumber;
      depth: z$1.ZodNumber;
    }, z$1.core.$strip>;
    findings: z$1.ZodArray<z$1.ZodObject<{
      code: z$1.ZodEnum<{
        binsOverlap: "binsOverlap";
        binOutOfDrawer: "binOutOfDrawer";
        binTooTall: "binTooTall";
        binsInStash: "binsInStash";
        sizeOutOfRange: "sizeOutOfRange";
        featureUnavailable: "featureUnavailable";
        lidIssue: "lidIssue";
        needsSplit: "needsSplit";
        partOverBed: "partOverBed";
        pieceOverBed: "pieceOverBed";
        plateOverDrawer: "plateOverDrawer";
        pocketsMeet: "pocketsMeet";
        pocketThinWall: "pocketThinWall";
        pocketInWall: "pocketInWall";
        pocketUnderLip: "pocketUnderLip";
        pocketThinFloor: "pocketThinFloor";
        pocketThinIsland: "pocketThinIsland";
        pocketOffFloor: "pocketOffFloor";
        pocketCutShort: "pocketCutShort";
        pocketsUnchecked: "pocketsUnchecked";
        pocketsTooMany: "pocketsTooMany";
      }>;
      severity: z$1.ZodEnum<{
        problem: "problem";
        warning: "warning";
      }>;
      count: z$1.ZodOptional<z$1.ZodNumber>;
      mm: z$1.ZodOptional<z$1.ZodNumber>;
      names: z$1.ZodOptional<z$1.ZodArray<z$1.ZodString>>;
      key: z$1.ZodOptional<z$1.ZodString>;
      text: z$1.ZodString;
    }, z$1.core.$strict>>;
    link: z$1.ZodString;
    exportLink: z$1.ZodOptional<z$1.ZodString>;
  }, z$1.core.$strip>;
}, z$1.core.$strip>;
export declare function runSplitPlan(input: SplitPlanInput): ToolOutput<SplitPlanData>;
export declare function runBinSizeFor(input: BinSizeForInput): ToolOutput<BinSizeForData>;
export declare function runPrintEstimate(input: PrintEstimateInput): ToolOutput<PrintEstimateData>;
export declare const DESIGN_BINS_MAX = 8;
export declare const designBinsInput: z$1.ZodObject<{
  designs: z$1.ZodArray<z$1.ZodObject<{
    name: z$1.ZodString;
    set: z$1.ZodDefault<z$1.ZodArray<z$1.ZodObject<{
      path: z$1.ZodString;
      value: z$1.ZodUnknown;
    }, z$1.core.$strict>>>;
    toolSet: z$1.ZodOptional<z$1.ZodObject<{
      family: z$1.ZodEnum<{
        combinationWrench: "combinationWrench";
        hexKey: "hexKey";
      }>;
      units: z$1.ZodEnum<{
        metric: "metric";
        sae: "sae";
      }>;
      sizes: z$1.ZodArray<z$1.ZodString>;
      clearanceMm: z$1.ZodOptional<z$1.ZodNumber>;
      labelSizeMm: z$1.ZodOptional<z$1.ZodUnion<readonly [z$1.ZodLiteral<0>, z$1.ZodNumber]>>;
      fingerChannel: z$1.ZodOptional<z$1.ZodBoolean>;
    }, z$1.core.$strict>>;
    pockets: z$1.ZodOptional<z$1.ZodArray<z$1.ZodObject<{
      path: z$1.ZodString;
      value: z$1.ZodUnknown;
    }, z$1.core.$strict>>>;
    listPockets: z$1.ZodOptional<z$1.ZodBoolean>;
    base: z$1.ZodOptional<z$1.ZodString>;
    bed: z$1.ZodOptional<z$1.ZodObject<{
      width: z$1.ZodNumber;
      depth: z$1.ZodOptional<z$1.ZodNumber>;
      unit: z$1.ZodEnum<{
        mm: "mm";
        in: "in";
        cm: "cm";
      }>;
    }, z$1.core.$strict>>;
    exportFormat: z$1.ZodOptional<z$1.ZodEnum<{
      stl: "stl";
      "3mf": "3mf";
      step: "step";
    }>>;
  }, z$1.core.$strict>>;
}, z$1.core.$strict>;
type DesignBinsInput = z$1.infer<typeof designBinsInput>;
export declare const designBinsData: z$1.ZodObject<{
  results: z$1.ZodArray<z$1.ZodObject<{
    name: z$1.ZodString;
    design: z$1.ZodNullable<z$1.ZodObject<{
      name: z$1.ZodString;
      size: z$1.ZodObject<{
        width: z$1.ZodNumber;
        depth: z$1.ZodNumber;
        height: z$1.ZodNumber;
        widthMm: z$1.ZodNumber;
        depthMm: z$1.ZodNumber;
        heightMm: z$1.ZodNumber;
      }, z$1.core.$strip>;
      changes: z$1.ZodArray<z$1.ZodObject<{
        path: z$1.ZodString;
        from: z$1.ZodUnknown;
        to: z$1.ZodUnknown;
      }, z$1.core.$strip>>;
      settings: z$1.ZodRecord<z$1.ZodString, z$1.ZodUnknown>;
      toolSet: z$1.ZodOptional<z$1.ZodObject<{
        id: z$1.ZodString;
        pockets: z$1.ZodNumber;
        fingerChannel: z$1.ZodBoolean;
      }, z$1.core.$strip>>;
      floor: z$1.ZodOptional<z$1.ZodObject<{
        pockets: z$1.ZodArray<z$1.ZodObject<{
          id: z$1.ZodString;
          shape: z$1.ZodEnum<{
            path: "path";
            rectangle: "rectangle";
            circle: "circle";
            slot: "slot";
            polygon: "polygon";
            trapezoid: "trapezoid";
            mesh: "mesh";
            knifeSlot: "knifeSlot";
            text: "text";
          }>;
          x: z$1.ZodNumber;
          y: z$1.ZodNumber;
          width: z$1.ZodNumber;
          depth: z$1.ZodNumber;
          rotation: z$1.ZodNumber;
          cutDepth: z$1.ZodNumber;
          splitDepth: z$1.ZodNullable<z$1.ZodNumber>;
          depthMode: z$1.ZodEnum<{
            fixed: "fixed";
            floor: "floor";
            through: "through";
          }>;
          clearance: z$1.ZodNumber;
          cornerRadius: z$1.ZodOptional<z$1.ZodNumber>;
          chamferWidth: z$1.ZodOptional<z$1.ZodNumber>;
          entryProfile: z$1.ZodOptional<z$1.ZodEnum<{
            chamfer: "chamfer";
            round: "round";
          }>>;
          cradle: z$1.ZodOptional<z$1.ZodLiteral<true>>;
          scoop: z$1.ZodOptional<z$1.ZodNumber>;
          openSides: z$1.ZodOptional<z$1.ZodArray<z$1.ZodObject<{
            side: z$1.ZodEnum<{
              front: "front";
              back: "back";
              left: "left";
              right: "right";
            }>;
            widthMm: z$1.ZodNumber;
            tunnel: z$1.ZodBoolean;
          }, z$1.core.$strict>>>;
          sides: z$1.ZodOptional<z$1.ZodNumber>;
          finger: z$1.ZodOptional<z$1.ZodEnum<{
            curved: "curved";
            flat: "flat";
          }>>;
          keepApart: z$1.ZodOptional<z$1.ZodBoolean>;
          leanDeg: z$1.ZodNumber;
          taper: z$1.ZodNullable<z$1.ZodNumber>;
          label: z$1.ZodString;
          group: z$1.ZodNullable<z$1.ZodString>;
          uncut: z$1.ZodNullable<z$1.ZodEnum<{
            hidden: "hidden";
            caption: "caption";
            noSize: "noSize";
            noFill: "noFill";
            noModel: "noModel";
          }>>;
          repeat: z$1.ZodNullable<z$1.ZodObject<{
            index: z$1.ZodNumber;
            of: z$1.ZodNumber;
          }, z$1.core.$strict>>;
          groupOp: z$1.ZodNullable<z$1.ZodEnum<{
            union: "union";
            subtract: "subtract";
            intersect: "intersect";
            exclude: "exclude";
          }>>;
          front: z$1.ZodBoolean;
        }, z$1.core.$strict>>;
        total: z$1.ZodNumber;
        floorMm: z$1.ZodObject<{
          width: z$1.ZodNumber;
          depth: z$1.ZodNumber;
        }, z$1.core.$strict>;
        fillMm: z$1.ZodNullable<z$1.ZodNumber>;
        shapedFloor: z$1.ZodBoolean;
        added: z$1.ZodNumber;
        changed: z$1.ZodNumber;
        removed: z$1.ZodNumber;
        room: z$1.ZodOptional<z$1.ZodArray<z$1.ZodUnion<readonly [z$1.ZodObject<{
          path: z$1.ZodEnum<{
            width: "width";
            depth: "depth";
            height: "height";
          }>;
          value: z$1.ZodNumber;
        }, z$1.core.$strict>, z$1.ZodObject<{
          path: z$1.ZodLiteral<"cutoutConfig.topOffset">;
          value: z$1.ZodNumber;
        }, z$1.core.$strict>]>>>;
      }, z$1.core.$strict>>;
      bedMm: z$1.ZodObject<{
        width: z$1.ZodNumber;
        depth: z$1.ZodNumber;
      }, z$1.core.$strip>;
      findings: z$1.ZodArray<z$1.ZodObject<{
        code: z$1.ZodEnum<{
          binsOverlap: "binsOverlap";
          binOutOfDrawer: "binOutOfDrawer";
          binTooTall: "binTooTall";
          binsInStash: "binsInStash";
          sizeOutOfRange: "sizeOutOfRange";
          featureUnavailable: "featureUnavailable";
          lidIssue: "lidIssue";
          needsSplit: "needsSplit";
          partOverBed: "partOverBed";
          pieceOverBed: "pieceOverBed";
          plateOverDrawer: "plateOverDrawer";
          pocketsMeet: "pocketsMeet";
          pocketThinWall: "pocketThinWall";
          pocketInWall: "pocketInWall";
          pocketUnderLip: "pocketUnderLip";
          pocketThinFloor: "pocketThinFloor";
          pocketThinIsland: "pocketThinIsland";
          pocketOffFloor: "pocketOffFloor";
          pocketCutShort: "pocketCutShort";
          pocketsUnchecked: "pocketsUnchecked";
          pocketsTooMany: "pocketsTooMany";
        }>;
        severity: z$1.ZodEnum<{
          problem: "problem";
          warning: "warning";
        }>;
        count: z$1.ZodOptional<z$1.ZodNumber>;
        mm: z$1.ZodOptional<z$1.ZodNumber>;
        names: z$1.ZodOptional<z$1.ZodArray<z$1.ZodString>>;
        key: z$1.ZodOptional<z$1.ZodString>;
        text: z$1.ZodString;
      }, z$1.core.$strict>>;
      link: z$1.ZodString;
      exportLink: z$1.ZodOptional<z$1.ZodString>;
    }, z$1.core.$strip>>;
    refusal: z$1.ZodNullable<z$1.ZodString>;
  }, z$1.core.$strip>>;
}, z$1.core.$strip>;
type DesignBinsData = z$1.infer<typeof designBinsData>;
interface BinDrawing {
  readonly svg: string;
  /** The size of the view box, in mm of the bin. */
  readonly width: number;
  readonly height: number;
}
interface DesignBinsOutput extends ToolOutput<DesignBinsData> {
  readonly drawings: readonly BinDrawing[];
}
export declare function runDesignBins(input: DesignBinsInput, context: ToolContext): Promise<DesignBinsOutput>;
/**
 * Designs a bin from setting changes with the bin designer's own checks, and
 * gives it back as a link. The server keeps nothing: a later call takes the
 * link as `base` to change the same design.
 */
interface DesignBinOutput extends ToolOutput<DesignBinData> {
  readonly drawing?: BinDrawing;
  /** The whole design, with the cutouts that `data.settings` leaves out. */
  readonly design?: {
    readonly name: string;
    readonly params: Record<string, unknown>;
  };
}
export declare function runDesignBin(input: DesignBinInput, context: ToolContext): Promise<DesignBinOutput>;
export declare const PROPOSAL_LIMITS: {
  readonly PENDING_MAX: 20;
  readonly KEPT_DAYS: 30;
};
export declare const mcpProposeChangesInput: z$1.ZodObject<{
  layoutId: z$1.ZodString;
  summary: z$1.ZodString;
  ops: z$1.ZodArray<z$1.ZodDiscriminatedUnion<[z$1.ZodObject<{
    label: z$1.ZodOptional<z$1.ZodString>;
    category: z$1.ZodOptional<z$1.ZodUnion<readonly [z$1.ZodObject<{
      id: z$1.ZodString;
    }, z$1.core.$strict>, z$1.ZodObject<{
      ref: z$1.ZodString;
    }, z$1.core.$strict>]>>;
    items: z$1.ZodOptional<z$1.ZodArray<z$1.ZodString>>;
    width: z$1.ZodNumber;
    depth: z$1.ZodNumber;
    height: z$1.ZodNumber;
    x: z$1.ZodNumber;
    y: z$1.ZodNumber;
    op: z$1.ZodLiteral<"addBin">;
    ref: z$1.ZodOptional<z$1.ZodString>;
    layer: z$1.ZodUnion<readonly [z$1.ZodObject<{
      id: z$1.ZodString;
    }, z$1.core.$strict>, z$1.ZodObject<{
      ref: z$1.ZodString;
    }, z$1.core.$strict>]>;
  }, z$1.core.$strict>, z$1.ZodObject<{
    op: z$1.ZodLiteral<"updateBin">;
    bin: z$1.ZodUnion<readonly [z$1.ZodObject<{
      id: z$1.ZodString;
    }, z$1.core.$strict>, z$1.ZodObject<{
      ref: z$1.ZodString;
    }, z$1.core.$strict>]>;
    set: z$1.ZodObject<{
      label: z$1.ZodOptional<z$1.ZodString>;
      category: z$1.ZodOptional<z$1.ZodUnion<readonly [z$1.ZodObject<{
        id: z$1.ZodString;
      }, z$1.core.$strict>, z$1.ZodObject<{
        ref: z$1.ZodString;
      }, z$1.core.$strict>]>>;
      items: z$1.ZodOptional<z$1.ZodArray<z$1.ZodString>>;
      width: z$1.ZodOptional<z$1.ZodNumber>;
      depth: z$1.ZodOptional<z$1.ZodNumber>;
      height: z$1.ZodOptional<z$1.ZodNumber>;
    }, z$1.core.$strict>;
  }, z$1.core.$strict>, z$1.ZodObject<{
    x: z$1.ZodNumber;
    y: z$1.ZodNumber;
    op: z$1.ZodLiteral<"moveBin">;
    bin: z$1.ZodUnion<readonly [z$1.ZodObject<{
      id: z$1.ZodString;
    }, z$1.core.$strict>, z$1.ZodObject<{
      ref: z$1.ZodString;
    }, z$1.core.$strict>]>;
    layer: z$1.ZodUnion<readonly [z$1.ZodObject<{
      id: z$1.ZodString;
    }, z$1.core.$strict>, z$1.ZodObject<{
      ref: z$1.ZodString;
    }, z$1.core.$strict>]>;
  }, z$1.core.$strict>, z$1.ZodObject<{
    op: z$1.ZodLiteral<"stashBin">;
    bin: z$1.ZodUnion<readonly [z$1.ZodObject<{
      id: z$1.ZodString;
    }, z$1.core.$strict>, z$1.ZodObject<{
      ref: z$1.ZodString;
    }, z$1.core.$strict>]>;
  }, z$1.core.$strict>, z$1.ZodObject<{
    op: z$1.ZodLiteral<"deleteBin">;
    bin: z$1.ZodUnion<readonly [z$1.ZodObject<{
      id: z$1.ZodString;
    }, z$1.core.$strict>, z$1.ZodObject<{
      ref: z$1.ZodString;
    }, z$1.core.$strict>]>;
  }, z$1.core.$strict>, z$1.ZodObject<{
    op: z$1.ZodLiteral<"addCategory">;
    ref: z$1.ZodString;
    name: z$1.ZodString;
  }, z$1.core.$strict>, z$1.ZodObject<{
    op: z$1.ZodLiteral<"addLayer">;
    ref: z$1.ZodString;
  }, z$1.core.$strict>], "op">>;
}, z$1.core.$strict>;
type McpProposeChangesInput = z$1.infer<typeof mcpProposeChangesInput>;
export declare const listProposalsInput: z$1.ZodObject<{}, z$1.core.$strict>;
export declare const mcpProposeDesignChangesInput: z$1.ZodObject<{
  designId: z$1.ZodString;
  summary: z$1.ZodString;
  set: z$1.ZodOptional<z$1.ZodArray<z$1.ZodObject<{
    path: z$1.ZodString;
    value: z$1.ZodUnknown;
  }, z$1.core.$strict>>>;
  pockets: z$1.ZodOptional<z$1.ZodArray<z$1.ZodObject<{
    path: z$1.ZodString;
    value: z$1.ZodUnknown;
  }, z$1.core.$strict>>>;
}, z$1.core.$strict>;
type McpProposeDesignChangesInput = z$1.infer<typeof mcpProposeDesignChangesInput>;
/** A proposal as the account keeps it, for the app to preview and apply. */
export declare const storedProposal: z$1.ZodDiscriminatedUnion<[z$1.ZodObject<{
  kind: z$1.ZodLiteral<"layout">;
  changeSet: z$1.ZodObject<{
    v: z$1.ZodLiteral<1>;
    layoutId: z$1.ZodString;
    baseRev: z$1.ZodString;
    summary: z$1.ZodString;
    ops: z$1.ZodArray<z$1.ZodDiscriminatedUnion<[z$1.ZodObject<{
      label: z$1.ZodOptional<z$1.ZodString>;
      category: z$1.ZodOptional<z$1.ZodUnion<readonly [z$1.ZodObject<{
        id: z$1.ZodString;
      }, z$1.core.$strict>, z$1.ZodObject<{
        ref: z$1.ZodString;
      }, z$1.core.$strict>]>>;
      items: z$1.ZodOptional<z$1.ZodArray<z$1.ZodString>>;
      width: z$1.ZodNumber;
      depth: z$1.ZodNumber;
      height: z$1.ZodNumber;
      x: z$1.ZodNumber;
      y: z$1.ZodNumber;
      op: z$1.ZodLiteral<"addBin">;
      ref: z$1.ZodOptional<z$1.ZodString>;
      layer: z$1.ZodUnion<readonly [z$1.ZodObject<{
        id: z$1.ZodString;
      }, z$1.core.$strict>, z$1.ZodObject<{
        ref: z$1.ZodString;
      }, z$1.core.$strict>]>;
    }, z$1.core.$strict>, z$1.ZodObject<{
      op: z$1.ZodLiteral<"updateBin">;
      bin: z$1.ZodUnion<readonly [z$1.ZodObject<{
        id: z$1.ZodString;
      }, z$1.core.$strict>, z$1.ZodObject<{
        ref: z$1.ZodString;
      }, z$1.core.$strict>]>;
      set: z$1.ZodObject<{
        label: z$1.ZodOptional<z$1.ZodString>;
        category: z$1.ZodOptional<z$1.ZodUnion<readonly [z$1.ZodObject<{
          id: z$1.ZodString;
        }, z$1.core.$strict>, z$1.ZodObject<{
          ref: z$1.ZodString;
        }, z$1.core.$strict>]>>;
        items: z$1.ZodOptional<z$1.ZodArray<z$1.ZodString>>;
        width: z$1.ZodOptional<z$1.ZodNumber>;
        depth: z$1.ZodOptional<z$1.ZodNumber>;
        height: z$1.ZodOptional<z$1.ZodNumber>;
      }, z$1.core.$strict>;
    }, z$1.core.$strict>, z$1.ZodObject<{
      x: z$1.ZodNumber;
      y: z$1.ZodNumber;
      op: z$1.ZodLiteral<"moveBin">;
      bin: z$1.ZodUnion<readonly [z$1.ZodObject<{
        id: z$1.ZodString;
      }, z$1.core.$strict>, z$1.ZodObject<{
        ref: z$1.ZodString;
      }, z$1.core.$strict>]>;
      layer: z$1.ZodUnion<readonly [z$1.ZodObject<{
        id: z$1.ZodString;
      }, z$1.core.$strict>, z$1.ZodObject<{
        ref: z$1.ZodString;
      }, z$1.core.$strict>]>;
    }, z$1.core.$strict>, z$1.ZodObject<{
      op: z$1.ZodLiteral<"stashBin">;
      bin: z$1.ZodUnion<readonly [z$1.ZodObject<{
        id: z$1.ZodString;
      }, z$1.core.$strict>, z$1.ZodObject<{
        ref: z$1.ZodString;
      }, z$1.core.$strict>]>;
    }, z$1.core.$strict>, z$1.ZodObject<{
      op: z$1.ZodLiteral<"deleteBin">;
      bin: z$1.ZodUnion<readonly [z$1.ZodObject<{
        id: z$1.ZodString;
      }, z$1.core.$strict>, z$1.ZodObject<{
        ref: z$1.ZodString;
      }, z$1.core.$strict>]>;
    }, z$1.core.$strict>, z$1.ZodObject<{
      op: z$1.ZodLiteral<"addCategory">;
      ref: z$1.ZodString;
      name: z$1.ZodString;
    }, z$1.core.$strict>, z$1.ZodObject<{
      op: z$1.ZodLiteral<"addLayer">;
      ref: z$1.ZodString;
    }, z$1.core.$strict>], "op">>;
  }, z$1.core.$strict>;
  id: z$1.ZodString;
  name: z$1.ZodString;
  createdAt: z$1.ZodNumber;
  status: z$1.ZodEnum<{
    applied: "applied";
    pending: "pending";
    declined: "declined";
  }>;
  decidedAt: z$1.ZodOptional<z$1.ZodNumber>;
}, z$1.core.$strict>, z$1.ZodObject<{
  kind: z$1.ZodLiteral<"design">;
  designId: z$1.ZodString;
  summary: z$1.ZodString;
  set: z$1.ZodArray<z$1.ZodObject<{
    path: z$1.ZodString;
    value: z$1.ZodUnknown;
  }, z$1.core.$strict>>;
  pockets: z$1.ZodArray<z$1.ZodObject<{
    path: z$1.ZodString;
    value: z$1.ZodUnknown;
  }, z$1.core.$strict>>;
  id: z$1.ZodString;
  name: z$1.ZodString;
  createdAt: z$1.ZodNumber;
  status: z$1.ZodEnum<{
    applied: "applied";
    pending: "pending";
    declined: "declined";
  }>;
  decidedAt: z$1.ZodOptional<z$1.ZodNumber>;
}, z$1.core.$strict>], "kind">;
type StoredProposal = z$1.infer<typeof storedProposal>;
declare const proposalData: z$1.ZodObject<{
  proposalId: z$1.ZodString;
  kind: z$1.ZodEnum<{
    design: "design";
    layout: "layout";
  }>;
  targetId: z$1.ZodString;
  name: z$1.ZodString;
  summary: z$1.ZodString;
  changes: z$1.ZodNumber;
  status: z$1.ZodEnum<{
    applied: "applied";
    pending: "pending";
    declined: "declined";
  }>;
  created: z$1.ZodString;
  decided: z$1.ZodNullable<z$1.ZodString>;
}, z$1.core.$strict>;
type ProposalData = z$1.infer<typeof proposalData>;
export declare const proposedChangesData: z$1.ZodObject<{
  proposal: z$1.ZodObject<{
    proposalId: z$1.ZodString;
    kind: z$1.ZodEnum<{
      design: "design";
      layout: "layout";
    }>;
    targetId: z$1.ZodString;
    name: z$1.ZodString;
    summary: z$1.ZodString;
    changes: z$1.ZodNumber;
    status: z$1.ZodEnum<{
      applied: "applied";
      pending: "pending";
      declined: "declined";
    }>;
    created: z$1.ZodString;
    decided: z$1.ZodNullable<z$1.ZodString>;
  }, z$1.core.$strict>;
}, z$1.core.$strict>;
export declare const proposalsData: z$1.ZodObject<{
  proposals: z$1.ZodArray<z$1.ZodObject<{
    proposalId: z$1.ZodString;
    kind: z$1.ZodEnum<{
      design: "design";
      layout: "layout";
    }>;
    targetId: z$1.ZodString;
    name: z$1.ZodString;
    summary: z$1.ZodString;
    changes: z$1.ZodNumber;
    status: z$1.ZodEnum<{
      applied: "applied";
      pending: "pending";
      declined: "declined";
    }>;
    created: z$1.ZodString;
    decided: z$1.ZodNullable<z$1.ZodString>;
  }, z$1.core.$strict>>;
  pendingMax: z$1.ZodNumber;
}, z$1.core.$strict>;
type ProposalsData = z$1.infer<typeof proposalsData>;
export declare function describeProposal(stored: StoredProposal): ProposalData;
export declare function formatProposals(data: ProposalsData): string;
/**
 * A set of edits to one layout, previewed before it applies. `baseRev` is the
 * `layoutRevision` that the preview saw, so a set made for an older state
 * cannot apply over newer edits.
 */
declare const changeSetSchema: z.ZodObject<{
  v: z.ZodLiteral<1>;
  layoutId: z.ZodString;
  baseRev: z.ZodString;
  summary: z.ZodString;
  ops: z.ZodArray<z.ZodDiscriminatedUnion<[z.ZodObject<{
    label: z.ZodOptional<z.ZodString>;
    category: z.ZodOptional<z.ZodUnion<readonly [z.ZodObject<{
      id: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
      ref: z.ZodString;
    }, z.core.$strict>]>>;
    items: z.ZodOptional<z.ZodArray<z.ZodString>>;
    width: z.ZodNumber;
    depth: z.ZodNumber;
    height: z.ZodNumber;
    x: z.ZodNumber;
    y: z.ZodNumber;
    op: z.ZodLiteral<"addBin">;
    ref: z.ZodOptional<z.ZodString>;
    layer: z.ZodUnion<readonly [z.ZodObject<{
      id: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
      ref: z.ZodString;
    }, z.core.$strict>]>;
  }, z.core.$strict>, z.ZodObject<{
    op: z.ZodLiteral<"updateBin">;
    bin: z.ZodUnion<readonly [z.ZodObject<{
      id: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
      ref: z.ZodString;
    }, z.core.$strict>]>;
    set: z.ZodObject<{
      label: z.ZodOptional<z.ZodString>;
      category: z.ZodOptional<z.ZodUnion<readonly [z.ZodObject<{
        id: z.ZodString;
      }, z.core.$strict>, z.ZodObject<{
        ref: z.ZodString;
      }, z.core.$strict>]>>;
      items: z.ZodOptional<z.ZodArray<z.ZodString>>;
      width: z.ZodOptional<z.ZodNumber>;
      depth: z.ZodOptional<z.ZodNumber>;
      height: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strict>;
  }, z.core.$strict>, z.ZodObject<{
    x: z.ZodNumber;
    y: z.ZodNumber;
    op: z.ZodLiteral<"moveBin">;
    bin: z.ZodUnion<readonly [z.ZodObject<{
      id: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
      ref: z.ZodString;
    }, z.core.$strict>]>;
    layer: z.ZodUnion<readonly [z.ZodObject<{
      id: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
      ref: z.ZodString;
    }, z.core.$strict>]>;
  }, z.core.$strict>, z.ZodObject<{
    op: z.ZodLiteral<"stashBin">;
    bin: z.ZodUnion<readonly [z.ZodObject<{
      id: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
      ref: z.ZodString;
    }, z.core.$strict>]>;
  }, z.core.$strict>, z.ZodObject<{
    op: z.ZodLiteral<"deleteBin">;
    bin: z.ZodUnion<readonly [z.ZodObject<{
      id: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
      ref: z.ZodString;
    }, z.core.$strict>]>;
  }, z.core.$strict>, z.ZodObject<{
    op: z.ZodLiteral<"addCategory">;
    ref: z.ZodString;
    name: z.ZodString;
  }, z.core.$strict>, z.ZodObject<{
    op: z.ZodLiteral<"addLayer">;
    ref: z.ZodString;
  }, z.core.$strict>], "op">>;
}, z.core.$strict>;
type ChangeSet = z.infer<typeof changeSetSchema>;
interface LayoutProposal {
  readonly name: string;
  readonly changeSet: ChangeSet;
  readonly bins: number;
  /** The layout after the changes, in the form that the sync store takes. */
  readonly after: Layout;
}
/** The words of a refusal: what did not happen, and the tool to call again. */
interface RefusalWords {
  readonly nothing: string;
  readonly tool: string;
}
/**
 * The change set for a saved layout, run with the same checks as an edit in
 * the app. The app runs it again on the layout as the maker has it then.
 */
export declare function prepareLayoutProposal(stored: StoredLayout | null, input: McpProposeChangesInput, words?: RefusalWords): Result<LayoutProposal, string>;
/** The result of a change that an assistant made to a saved item directly. */
export declare const appliedChangesData: z$1.ZodObject<{
  kind: z$1.ZodEnum<{
    design: "design";
    layout: "layout";
  }>;
  targetId: z$1.ZodString;
  name: z$1.ZodString;
  versionId: z$1.ZodString;
}, z$1.core.$strict>;
/** A restore of a deleted item brings it back, and then the server has no item to keep a copy of. */
export declare const restoredVersionData: z$1.ZodObject<{
  kind: z$1.ZodEnum<{
    design: "design";
    layout: "layout";
  }>;
  targetId: z$1.ZodString;
  name: z$1.ZodString;
  versionId: z$1.ZodOptional<z$1.ZodString>;
}, z$1.core.$strict>;
export declare const deleteLayoutInput: z$1.ZodObject<{
  layoutId: z$1.ZodString;
}, z$1.core.$strict>;
export declare const renameItemInput: z$1.ZodObject<{
  kind: z$1.ZodEnum<{
    design: "design";
    layout: "layout";
  }>;
  id: z$1.ZodString;
  name: z$1.ZodString;
}, z$1.core.$strict>;
export declare const tagDesignInput: z$1.ZodObject<{
  designId: z$1.ZodString;
  add: z$1.ZodOptional<z$1.ZodArray<z$1.ZodString>>;
  remove: z$1.ZodOptional<z$1.ZodArray<z$1.ZodString>>;
  tags: z$1.ZodOptional<z$1.ZodArray<z$1.ZodString>>;
}, z$1.core.$strict>;
export declare const taggedDesignData: z$1.ZodObject<{
  kind: z$1.ZodEnum<{
    design: "design";
    layout: "layout";
  }>;
  targetId: z$1.ZodString;
  name: z$1.ZodString;
  versionId: z$1.ZodString;
  tags: z$1.ZodArray<z$1.ZodString>;
}, z$1.core.$strict>;
export declare const listVersionsInput: z$1.ZodObject<{
  targetId: z$1.ZodOptional<z$1.ZodString>;
}, z$1.core.$strict>;
export declare const restoreVersionInput: z$1.ZodObject<{
  versionId: z$1.ZodString;
}, z$1.core.$strict>;
declare const versionData: z$1.ZodObject<{
  versionId: z$1.ZodString;
  kind: z$1.ZodEnum<{
    design: "design";
    layout: "layout";
  }>;
  targetId: z$1.ZodString;
  name: z$1.ZodString;
  cause: z$1.ZodEnum<{
    change: "change";
    delete: "delete";
    restore: "restore";
  }>;
  by: z$1.ZodString;
  created: z$1.ZodString;
  summary: z$1.ZodOptional<z$1.ZodString>;
}, z$1.core.$strict>;
type VersionData = z$1.infer<typeof versionData>;
export declare const versionsData: z$1.ZodObject<{
  versions: z$1.ZodArray<z$1.ZodObject<{
    versionId: z$1.ZodString;
    kind: z$1.ZodEnum<{
      design: "design";
      layout: "layout";
    }>;
    targetId: z$1.ZodString;
    name: z$1.ZodString;
    cause: z$1.ZodEnum<{
      change: "change";
      delete: "delete";
      restore: "restore";
    }>;
    by: z$1.ZodString;
    created: z$1.ZodString;
    summary: z$1.ZodOptional<z$1.ZodString>;
  }, z$1.core.$strict>>;
  keptMax: z$1.ZodNumber;
  keptDays: z$1.ZodNumber;
}, z$1.core.$strict>;
type VersionsData = z$1.infer<typeof versionsData>;
interface KeptVersionRecord {
  readonly id: string;
  readonly kind: 'layout' | 'design';
  readonly itemId: string;
  readonly name: string;
  readonly cause: 'change' | 'delete' | 'restore';
  readonly by: string;
  readonly createdAt: number;
  readonly note?: string;
}
export declare const versionMoment: (ms: number) => string;
export declare function describeVersion(kept: KeptVersionRecord): VersionData;
export declare function formatVersions(data: VersionsData): string;
interface DesignProposal {
  readonly name: string;
  readonly set: NonNullable<McpProposeDesignChangesInput['set']>;
  readonly pockets: NonNullable<McpProposeDesignChangesInput['pockets']>;
  /** What the changes do to the saved design, for the assistant. */
  readonly effect: string;
}
/**
 * The changes for a saved bin design, run with the checks that the bin
 * designer runs on a change. The app runs them again on the design as the
 * maker has it then.
 */
export declare function prepareDesignProposal(stored: StoredDesign | null, input: McpProposeDesignChangesInput): Result<DesignProposal, string>;
/**
 * A baseplate for a drawer or a grid, with the settings that the call
 * changes, built by the code that opens its link. The link makes a new
 * layout on the baseplate page, so the app shows the plate of this answer.
 */
export declare function runBaseplateSetup(input: BaseplateSetupInput, context: ToolContext): ToolOutput<BaseplateSetupData>;
export { type AskCommand, type BaseplateSetupData, type BaseplateSetupInput, type BinSizeForData, type BinSizeForInput, type CheckCommand, type CheckFinding, type CheckLayoutData, type CheckLayoutInput, type CheckLayoutOutput, type DesignBinData, type DesignBinInput, type DesignBinsData, type DesignBinsInput, type DesignBinsOutput, type DesignReaderToolName, type DrawerFitData, type DrawerFitInput, type DrawerFitOutput, type MyBaseplateData, type MyCutoutsData, type MyDesignData, type MyDesignsData, type MyLayoutData, type MyLayoutsData, type MySettingsData, type PlanCommand, type PlanDrawersData, type PlanDrawersInput, type PlanDrawersOutput, type PlanLayoutData, type PlanInput as PlanLayoutInput, type PlanLayoutOutput, type PlanView, type PocketSummary, type PrintEstimateData, type PrintEstimateInput, type ProposeBaseplateChangesData, type ProposeBaseplateChangesInput, type ProposeChangesData, type ProposeChangesInput, type ProposeCutoutChangesData, type ProposeCutoutChangesInput, type ProposeDesignChangesData, type ProposeDesignChangesInput, type ReadMyBaseplateData, type ReadMyCutoutsData, type ReadMyDesignData, type ReadMyLayoutData, type ReaderToolName, type RefusalWords, type Result, type SettingChange, type SplitPlanData, type SplitPlanInput, type StoredDesign, type StoredFolder, type StoredLayout, type StoredProposal, type ToolContext, type ToolOutput, mcpPlanInput as mcpPlanLayoutInput, planInput as planLayoutInput, publicPlanInput as publicPlanLayoutInput };