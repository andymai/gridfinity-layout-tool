import type { LabelSocketStyle } from '@/shared/constants/labelPlates';
import type { TextStyleOverride } from './text';

/** Horizontal alignment of each label tab within its compartment column */
export type LabelTabAlignment = 'left' | 'center' | 'right';

/** Support structure style for the label tab */
export type LabelTabSupport = 'bracket' | 'solid' | 'fillet';

/**
 * Which compartment edges receive label tabs. 'back' (default) is the legacy
 * behavior. 'front' anchors tabs to the front wall instead, 'both' renders a
 * tab at each edge — the tuck-under-ledge use case from.
 */
export type LabelTabEdges = 'back' | 'front' | 'both';

/**
 * What the label tab face carries: engraved/embossed text (legacy default)
 * or a click-in socket for swappable label plates. Socket geometry
 * follows the de-facto interchange standard pinned in
 * `@/shared/constants/labelPlates`, so separately printed plates transfer
 * between bins and ecosystem plates click in.
 */
export type LabelTabMode = 'text' | 'socket';

/** Label tab configuration for back-wall identification shelf */
export interface LabelTabConfig {
  readonly enabled: boolean;
  /**
   * Tab face mode. Absent = 'text' — the legacy engraved/embossed text
   * behavior, so existing saved designs are untouched.
   */
  readonly mode?: LabelTabMode;
  /**
   * Signed fit offset (mm) added to the TOTAL socket clearance in socket
   * mode, for per-printer fit calibration. Bounds
   * `[LABEL_PLATE_FIT_OFFSET_MIN, LABEL_PLATE_FIT_OFFSET_MAX]`; see
   * `effectiveLabelSocketClearance`.
   */
  readonly plateFitOffset?: number;
  /**
   * Socket profile in socket mode. Absent = 'clickIn' — the Cullenect
   * click-in pocket. 'slideChannel' swaps the retention ribs for overhanging
   * lips with a side mouth: the plate slides in from the compartment side
   * and parks behind a floor detent. Both styles take the same standard
   * plates.
   */
  readonly socketStyle?: LabelSocketStyle;
  /**
   * Click-in sockets only: a tweezer recess on the pocket's free edge so a
   * seated plate can be lifted out. Absent = no recess.
   */
  readonly removalHole?: boolean;
  /** Support structure: 'bracket' = open gussets, 'solid' = filled triangle */
  readonly support: LabelTabSupport;
  /** Depth of tab from inner back wall (horizontal inward), in mm */
  readonly depth: number;
  /** Width of each tab as percentage of compartment column width (1-100) */
  readonly width: number;
  /**
   * Z position of the shelf TOP above the cavity floor, in mm. When absent
   * (default), the shelf anchors to the wall top — identical to the original
   * label-tab behavior. Lowering this value drops the shelf down, creating a
   * tuck-under pocket between the stacking rim and the shelf (useful for
   * keeping springy contents from popping out — see).
   *
   * Bounds enforced by the UI: `[tabDepth + 1, interiorHeight]`. The geometry
   * layer also guards against degenerate configs (returns null when the
   * gusset has no room).
   */
  readonly height?: number;
  /**
   * The shelf's ceiling rises with `extraWallHeightMm`, as the walls and the
   * stacking lip do, on a bin with no dividers (`labelShelfCollarRoomMm`).
   * Absent = the ceiling of the bin without the collar, which is where every
   * design saved before this field put its shelf, so a design keeps the
   * geometry it was printed with until its owner edits the tabs or the collar.
   * The store sets it on those edits (`updateLabel`, `setParam`).
   */
  readonly followsExtraWallHeight?: boolean;
  /**
   * Raised rim along each tab's free edge (the edge opposite its anchor wall)
   * that stops a loose paper/vinyl label sliding off. Absent/false =
   * flat shelf, the legacy behavior. Enabling it drops the shelf by
   * {@link lipHeight} so the rim tops out at the interior ceiling instead of
   * standing proud and breaking stackability (see `defaultLabelShelfTopMm`).
   *
   * Text-mode only: socket tabs retain their own plates, and the slide-channel
   * socket's insertion mouth is on the same free edge. The UI hides the control
   * in socket mode; the geometry builder also guards.
   */
  readonly lip?: boolean;
  /**
   * Lip height in mm (default {@link LABEL_TAB_LIP_HEIGHT_DEFAULT_MM} = 1).
   * Only consulted when {@link lip} is true. Bounds
   * `[LABEL_TAB_LIP_HEIGHT_MIN_MM, LABEL_TAB_LIP_HEIGHT_MAX_MM]`, clamped in
   * `labelLipReservationMm`.
   */
  readonly lipHeight?: number;
  /** Horizontal alignment within each compartment column */
  readonly alignment: LabelTabAlignment;
  /**
   * Which edges of each compartment receive tabs. When absent (default),
   * tabs anchor to the back wall — identical to the original behavior.
   * 'front' anchors to the front wall; 'both' renders a tab at each edge,
   * which is what the tuck-under-ledge use case needs.
   *
   * For 'both' on a multi-row layout: each compartment with both a back
   * AND a front edge gets two tabs (mirroring how the existing back-tab
   * logic already places one tab per back-edge group, outer or interior).
   */
  readonly edges?: LabelTabEdges;
  /**
   * Distance in mm the tab moves INWARD from its anchor wall. For 'back',
   * positive `inset` moves toward the front; for 'front', positive moves
   * toward the back; for 'both', both tabs move inward symmetrically.
   *
   * Bounds: `[0, MAX_LABEL_TAB_INSET]`, with a runtime clamp based on the
   * compartment depth so the tab can't pass the opposite wall. When 'both'
   * tabs would collide (2·depth + 2·inset > compartmentDepth), the front
   * tab is silently dropped and the UI shows an inline warning.
   */
  readonly inset?: number;
  /**
   * Optional per-design style override for engraved compartment text on
   * label tabs. When omitted, `BinParams.textDefaults` apply unchanged.
   */
  readonly textStyle?: TextStyleOverride;
  /**
   * Treat the label as one full-width shelf per row rather than one per
   * compartment — the narrow-compartment case (charging cables) where
   * per-compartment tabs are too small to read.
   *
   * Absent = false, the historical per-compartment behavior.
   *
   * A row only receives a spanning tab where a wall actually runs the full
   * inner width behind it; a shelf needs something to hang from, so rows whose
   * compartments merge across the boundary are skipped exactly as they are
   * today. Text comes from {@link rowTexts}, not `compartmentTexts`.
   */
  readonly span?: boolean;
  /**
   * Captions for spanning tabs, indexed by the ROW whose edge hosts the tab.
   * Only consulted when {@link span} is true.
   *
   * Deliberately lives here rather than beside `compartments.compartmentTexts`:
   * every array on `compartments` is COMPARTMENT-indexed, so they are dropped
   * by `setCompartmentGrid` and renumbered by `normalizeIdsWithRemap`. This one
   * is row-indexed and must survive both untouched — putting it there would
   * have made it silently ride along in that reducer's `...keep` spread and
   * carry stale captions across a grid reset.
   *
   * Entries past the current row count are ignored, not trimmed, so shrinking
   * and re-growing the grid restores what was typed.
   *
   * Mutable element type mirrors the sibling text arrays (Immer `Draft`).
   */
  readonly rowTexts?: string[];
}
