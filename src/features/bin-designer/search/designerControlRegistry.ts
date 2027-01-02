/**
 * The bin designer's search index, in two layers:
 *
 * - `DESIGNER_CONTROL_SEARCH` — one record per `data-help-target` SECTION, with
 *   i18n title/description/synonyms. These are the browse-level entries.
 * - `DESIGNER_OPTION_RECORDS` — finer sub-options inside those sections
 *   (Lightweight floor, Screw holes, Lid grip, …). Each reuses an existing
 *   translated label key and carries English-only synonyms, so richer coverage
 *   costs no new translation. An option's `section` is its breadcrumb parent
 *   and its jump target. Most options have no marker of their own, so they land
 *   on the section; one that names a `target` lands on that marker inside it.
 *
 * A control's group is not duplicated here: it comes from `groupForControl`
 * in the settings manifest.
 */

import {
  DETACHABLE_FEET_TARGET,
  EXACT_SIZES_TARGET,
  HALF_GRID_TARGET,
  MAGNET_HOLES_TARGET,
  NOZZLE_TARGET,
  PRINT_BED_TARGET,
  SCAN_TOOL_TARGET,
  SCREW_HOLES_TARGET,
  STACKING_LIP_TARGET,
  TOOL_SET_TARGET,
  UNITS_TARGET,
  WALL_CONNECTORS_TARGET,
} from './controlAvailability';

export interface DesignerControlSearchEntry {
  /** The `data-help-target` marker; the argument `jumpToDesignerControl` takes. */
  readonly controlId: string;
  readonly titleKey: string;
  readonly descriptionKey: string;
  readonly keywordsKey: string;
}

export const DESIGNER_CONTROL_SEARCH: readonly DesignerControlSearchEntry[] = [
  {
    controlId: 'bd-dimensions',
    titleKey: 'help.target.binDesigner.dimensions.title',
    descriptionKey: 'help.target.binDesigner.dimensions.description',
    keywordsKey: 'help.target.binDesigner.dimensions.keywords',
  },
  {
    controlId: 'bd-overhang',
    titleKey: 'help.target.binDesigner.overhang.title',
    descriptionKey: 'help.target.binDesigner.overhang.description',
    keywordsKey: 'help.target.binDesigner.overhang.keywords',
  },
  {
    controlId: 'bd-shape',
    titleKey: 'help.target.binDesigner.shape.title',
    descriptionKey: 'help.target.binDesigner.shape.description',
    keywordsKey: 'help.target.binDesigner.shape.keywords',
  },
  {
    controlId: 'bd-slant',
    titleKey: 'help.target.binDesigner.slant.title',
    descriptionKey: 'help.target.binDesigner.slant.description',
    keywordsKey: 'help.target.binDesigner.slant.keywords',
  },
  {
    controlId: 'bd-low-front',
    titleKey: 'help.target.binDesigner.lowFront.title',
    descriptionKey: 'help.target.binDesigner.lowFront.description',
    keywordsKey: 'help.target.binDesigner.lowFront.keywords',
  },
  {
    controlId: 'bd-walls',
    titleKey: 'help.target.binDesigner.walls.title',
    descriptionKey: 'help.target.binDesigner.walls.description',
    keywordsKey: 'help.target.binDesigner.walls.keywords',
  },
  {
    controlId: 'bd-base',
    titleKey: 'help.target.binDesigner.base.title',
    descriptionKey: 'help.target.binDesigner.base.description',
    keywordsKey: 'help.target.binDesigner.base.keywords',
  },
  {
    controlId: 'bd-interior',
    titleKey: 'help.target.binDesigner.interior.title',
    descriptionKey: 'help.target.binDesigner.interior.description',
    keywordsKey: 'help.target.binDesigner.interior.keywords',
  },
  {
    controlId: 'bd-label-tabs',
    titleKey: 'help.target.binDesigner.labelTabs.title',
    descriptionKey: 'help.target.binDesigner.labelTabs.description',
    keywordsKey: 'help.target.binDesigner.labelTabs.keywords',
  },
  {
    controlId: 'bd-label-slots',
    titleKey: 'help.target.binDesigner.labelSlots.title',
    descriptionKey: 'help.target.binDesigner.labelSlots.description',
    keywordsKey: 'help.target.binDesigner.labelSlots.keywords',
  },
  {
    controlId: 'bd-interior-fillet',
    titleKey: 'help.target.binDesigner.interiorFillet.title',
    descriptionKey: 'help.target.binDesigner.interiorFillet.description',
    keywordsKey: 'help.target.binDesigner.interiorFillet.keywords',
  },
  {
    controlId: 'bd-scoop',
    titleKey: 'help.target.binDesigner.scoop.title',
    descriptionKey: 'help.target.binDesigner.scoop.description',
    keywordsKey: 'help.target.binDesigner.scoop.keywords',
  },
  {
    controlId: 'bd-knife-rest',
    titleKey: 'help.target.binDesigner.knifeBlock.title',
    descriptionKey: 'help.target.binDesigner.knifeBlock.description',
    keywordsKey: 'help.target.binDesigner.knifeBlock.keywords',
  },
  {
    controlId: 'bd-top-rim',
    titleKey: 'help.target.binDesigner.topRim.title',
    descriptionKey: 'help.target.binDesigner.topRim.description',
    keywordsKey: 'help.target.binDesigner.topRim.keywords',
  },
  {
    controlId: 'bd-lid',
    titleKey: 'help.target.binDesigner.lid.title',
    descriptionKey: 'help.target.binDesigner.lid.description',
    keywordsKey: 'help.target.binDesigner.lid.keywords',
  },
  // bd-lid-grip and bd-lid-texture are intentionally omitted: each marker is a bare node inside
  // LidSection that mounts only when the lid is effectively enabled (and is
  // display:none for slide lids), so a search result would dead-end in the
  // common no-lid case. The lid itself (bd-lid) stays searchable and lands the
  // user on the section where the grip lives.
  {
    controlId: 'bd-pull-tab',
    titleKey: 'help.target.binDesigner.pullTab.title',
    descriptionKey: 'help.target.binDesigner.pullTab.description',
    keywordsKey: 'help.target.binDesigner.pullTab.keywords',
  },
  {
    controlId: 'bd-handles',
    titleKey: 'help.target.binDesigner.handles.title',
    descriptionKey: 'help.target.binDesigner.handles.description',
    keywordsKey: 'help.target.binDesigner.handles.keywords',
  },
  {
    controlId: 'bd-wall-cutouts',
    titleKey: 'help.target.binDesigner.wallCutouts.title',
    descriptionKey: 'help.target.binDesigner.wallCutouts.description',
    keywordsKey: 'help.target.binDesigner.wallCutouts.keywords',
  },
  {
    controlId: 'bd-slide-tray',
    titleKey: 'help.target.binDesigner.slideTray.title',
    descriptionKey: 'help.target.binDesigner.slideTray.description',
    keywordsKey: 'help.target.binDesigner.slideTray.keywords',
  },
  {
    controlId: 'bd-type',
    titleKey: 'help.target.binDesigner.type.title',
    descriptionKey: 'help.target.binDesigner.type.description',
    keywordsKey: 'help.target.binDesigner.type.keywords',
  },
  {
    controlId: 'bd-colors',
    titleKey: 'help.target.binDesigner.colors.title',
    descriptionKey: 'help.target.binDesigner.colors.description',
    keywordsKey: 'help.target.binDesigner.colors.keywords',
  },
  {
    controlId: 'bd-wall-style',
    titleKey: 'help.target.binDesigner.wallStyle.title',
    descriptionKey: 'help.target.binDesigner.wallStyle.description',
    keywordsKey: 'help.target.binDesigner.wallStyle.keywords',
  },
  {
    controlId: 'bd-wall-texture',
    titleKey: 'help.target.binDesigner.wallTexture.title',
    descriptionKey: 'help.target.binDesigner.wallTexture.description',
    keywordsKey: 'help.target.binDesigner.wallTexture.keywords',
  },
  {
    controlId: 'bd-floor-pattern',
    titleKey: 'help.target.binDesigner.floorPattern.title',
    descriptionKey: 'help.target.binDesigner.floorPattern.description',
    keywordsKey: 'help.target.binDesigner.floorPattern.keywords',
  },
  {
    controlId: 'bd-floor-texture',
    titleKey: 'help.target.binDesigner.floorTexture.title',
    descriptionKey: 'help.target.binDesigner.floorTexture.description',
    keywordsKey: 'help.target.binDesigner.floorTexture.keywords',
  },
  {
    controlId: 'bd-wall-text',
    titleKey: 'help.target.binDesigner.wallText.title',
    descriptionKey: 'help.target.binDesigner.wallText.description',
    keywordsKey: 'help.target.binDesigner.wallText.keywords',
  },
  {
    controlId: 'bd-lid-text',
    titleKey: 'help.target.binDesigner.lidText.title',
    descriptionKey: 'help.target.binDesigner.lidText.description',
    keywordsKey: 'help.target.binDesigner.lidText.keywords',
  },
  {
    controlId: 'bd-floor-text',
    titleKey: 'help.target.binDesigner.floorText.title',
    descriptionKey: 'help.target.binDesigner.floorText.description',
    keywordsKey: 'help.target.binDesigner.floorText.keywords',
  },
  {
    controlId: 'bd-print-fit',
    titleKey: 'help.target.binDesigner.printFit.title',
    descriptionKey: 'help.target.binDesigner.printFit.description',
    keywordsKey: 'help.target.binDesigner.printFit.keywords',
  },
];

export interface DesignerOptionRecord {
  readonly id: string;
  /** An existing, already-translated i18n key for the visible label. */
  readonly labelKey: string;
  /** The owning section's controlId — the breadcrumb parent and the jump target. */
  readonly section: string;
  /**
   * A marker inside the section to land on once it is open, for an option that
   * is one button rather than a whole section. Absent from the DOM, the jump
   * stops at the section.
   */
  readonly target?: string;
  /** English-only, match-only synonyms; never displayed, so they need no locale. */
  readonly keywords: readonly string[];
}

/**
 * Finer sub-options, curated to the terms users actually type. Labels reuse
 * existing translated keys; synonyms are English (domain terms stay English in
 * every locale anyway). Add an entry here, and its coverage is pinned by the
 * golden-set eval in `searchCoverage.test.tsx`.
 */
export const DESIGNER_OPTION_RECORDS: readonly DesignerOptionRecord[] = [
  // Base
  {
    id: 'opt-lightweight',
    labelKey: 'binDesigner.lightweight',
    section: 'bd-base',
    keywords: [
      'lightweight',
      'lightweight floor',
      'weight savings',
      'honeycomb',
      'infill',
      'hollow',
      'gyroid',
      'foot wall',
      'foot thickness',
    ],
  },
  {
    id: 'opt-stacking-lip',
    labelKey: 'assembledHeight.stackingLip',
    section: 'bd-top-rim',
    target: STACKING_LIP_TARGET,
    keywords: ['stacking lip', 'stack', 'lip', 'rim', 'stackable', 'mating'],
  },
  {
    id: 'opt-lip-notches',
    labelKey: 'binDesigner.base.lipNotches',
    section: 'bd-top-rim',
    keywords: [
      'lip notches',
      'notch',
      'notches',
      'stack smaller bins',
      'sliding',
      'locate',
      'register',
      'grid lines',
    ],
  },
  {
    id: 'opt-magnets',
    labelKey: 'binDesigner.base.magnetHoles',
    section: 'bd-base',
    target: MAGNET_HOLES_TARGET,
    keywords: [
      'magnet',
      'magnets',
      'magnetic',
      'magnet holes',
      'magnet size',
      'magnet diameter',
      'hold down',
      'mount',
    ],
  },
  {
    id: 'opt-screws',
    labelKey: 'binDesigner.base.screwHoles',
    section: 'bd-base',
    target: SCREW_HOLES_TARGET,
    keywords: ['screw', 'screws', 'screw holes', 'mounting', 'fasten', 'countersink'],
  },
  {
    id: 'opt-corner-holes',
    labelKey: 'binDesigner.base.cornerHolesOnly',
    section: 'bd-base',
    keywords: ['corner magnets', 'corners only', 'fewer magnets', 'outer corners', 'four magnets'],
  },
  {
    id: 'opt-detachable-feet',
    labelKey: 'binDesigner.detachableFeet',
    section: 'bd-base',
    target: DETACHABLE_FEET_TARGET,
    keywords: ['detachable feet', 'removable feet', 'pin feet', 'snap feet', 'modular feet'],
  },
  {
    id: 'opt-half-sockets',
    labelKey: 'binDesigner.halfSockets',
    section: 'bd-base',
    keywords: ['half sockets', 'half grid feet', 'half pockets'],
  },
  {
    id: 'opt-foot-lattice',
    labelKey: 'binDesigner.footLattice',
    section: 'bd-base',
    keywords: ['foot lattice', 'foot layout', 'foot pattern'],
  },
  {
    id: 'opt-flat-base',
    labelKey: 'binDesigner.flatFloor',
    section: 'bd-base',
    keywords: ['flat base', 'flat bottom', 'no feet', 'solid base'],
  },
  {
    id: 'opt-spacer',
    labelKey: 'binDesigner.spacer',
    section: 'bd-base',
    keywords: ['spacer', 'filler', 'riser', 'shim', 'gap filler'],
  },
  {
    id: 'opt-base-only',
    labelKey: 'binDesigner.tile',
    section: 'bd-base',
    keywords: ['base only', 'tile', 'plate', 'foot tile'],
  },
  {
    id: 'opt-lid-base',
    labelKey: 'binDesigner.lidBottom',
    section: 'bd-base',
    keywords: ['lid base', 'tray bottom', 'matching tray'],
  },
  {
    id: 'opt-nesting-body',
    labelKey: 'binDesigner.base.bodyType.nesting',
    section: 'bd-base',
    keywords: ['nesting', 'stacking', 'continuous base', 'four corner magnets', 'bed floor'],
  },
  // Lid
  {
    id: 'opt-lid-attachment',
    labelKey: 'binDesigner.lid.attachment',
    section: 'bd-lid',
    keywords: [
      'attachment',
      'friction',
      'click rails',
      'magnetic lid',
      'slide lid',
      'hinged',
      'snap',
      'flip',
    ],
  },
  {
    id: 'opt-lid-grip',
    labelKey: 'help.target.binDesigner.lidGrip.title',
    section: 'bd-lid',
    keywords: [
      'grip',
      'pry',
      'thumb',
      'chamfer',
      'shadow line',
      'scallop',
      'notch',
      'open lid',
      'remove lid',
      'fingernail',
    ],
  },
  {
    id: 'opt-lid-top-surface',
    labelKey: 'binDesigner.lid.section.topSurface',
    section: 'bd-lid',
    keywords: ['top surface', 'flat top', 'stackable top', 'tray top', 'recessed'],
  },
  {
    id: 'opt-lid-texture',
    labelKey: 'binDesigner.lidTexture.title',
    section: 'bd-lid',
    target: 'bd-lid-texture',
    keywords: ['lid texture', 'knurl', 'grip', 'diamond', 'ribs', 'non-slip', 'textured top'],
  },
  {
    id: 'opt-lid-extra-height',
    labelKey: 'binDesigner.lid.extraHeight',
    section: 'bd-lid',
    keywords: ['extra lid height', 'deeper lid', 'cavity', 'headroom', 'lid height units', 'level'],
  },
  // Walls
  {
    id: 'opt-wall-thickness',
    labelKey: 'binDesigner.wallThickness',
    section: 'bd-walls',
    keywords: ['wall thickness', 'thickness', 'wall width', 'perimeters'],
  },
  {
    id: 'opt-open-side',
    labelKey: 'binDesigner.wallCutouts.openSide',
    section: 'bd-wall-cutouts',
    keywords: ['open side', 'open front', 'remove wall', 'no wall', 'missing wall'],
  },
  // Floor
  {
    id: 'opt-drainage-holes',
    labelKey: 'binDesigner.base.floorPattern',
    section: 'bd-floor-pattern',
    keywords: ['drainage', 'drain holes', 'vent holes', 'perforated floor', 'airflow'],
  },
  // Interior
  {
    id: 'opt-interior-bento',
    labelKey: 'binDesigner.interior.bento.title',
    section: 'bd-interior',
    keywords: ['bento', 'freeform', 'custom sizes', 'mixed compartments', 'exact compartment size'],
  },
  {
    id: 'opt-interior-slotted',
    labelKey: 'binDesigner.interior.slotted.title',
    section: 'bd-interior',
    keywords: ['removable dividers', 'slotted', 'slots', 'adjustable dividers'],
  },
  {
    id: 'opt-scan-tool',
    labelKey: 'binDesigner.cutouts.scanImport.title',
    section: 'bd-interior',
    target: SCAN_TOOL_TARGET,
    keywords: ['scan', 'trace', 'photo', 'picture', 'camera', 'phone', 'outline', 'tool shape'],
  },
  {
    id: 'opt-tool-set',
    labelKey: 'binDesigner.toolSets.addTitle',
    section: 'bd-interior',
    target: TOOL_SET_TARGET,
    keywords: [
      'wrench set',
      'spanner',
      'hex key',
      'allen key',
      'allen wrench',
      'tool set',
      'tool holder',
      'battery holder',
      'batteries',
      'drill bit holder',
      'drill bits',
      'socket set',
      'socket holder',
      'ratchet',
      'shadow board',
    ],
  },
  {
    id: 'opt-interior-solid',
    labelKey: 'binDesigner.interior.solid.title',
    section: 'bd-interior',
    keywords: ['solid', 'cutout', 'pockets', 'custom shapes'],
  },
  {
    id: 'opt-interior-grid',
    labelKey: 'binDesigner.interior.standard.title',
    section: 'bd-interior',
    keywords: ['grid dividers', 'compartments', 'rows', 'columns'],
  },
  {
    id: 'opt-exact-sizes',
    labelKey: 'binDesigner.exactSizes.title',
    section: 'bd-interior',
    target: EXACT_SIZES_TARGET,
    keywords: ['compartment width', 'compartment depth', 'column width', 'row depth', 'uneven'],
  },
  // Label tabs
  {
    id: 'opt-label-support',
    labelKey: 'binDesigner.tabSupport',
    section: 'bd-label-tabs',
    keywords: ['bracket', 'solid', 'fillet', 'underhang', 'tab support'],
  },
  {
    id: 'opt-label-mode',
    labelKey: 'binDesigner.tabMode',
    section: 'bd-label-tabs',
    keywords: ['engraved', 'socket', 'plate', 'label style', 'removal hole', 'tweezer'],
  },
  {
    id: 'opt-label-edges',
    labelKey: 'binDesigner.tabEdges',
    section: 'bd-label-tabs',
    keywords: ['front', 'back', 'both ends', 'tab placement'],
  },
  // Dimensions
  {
    id: 'opt-half-grid',
    labelKey: 'binDesigner.halfBinMode',
    section: 'bd-dimensions',
    target: HALF_GRID_TARGET,
    keywords: ['half grid', 'half bin', 'half unit', 'fractional', 'half size'],
  },
  {
    id: 'opt-extra-wall-height',
    labelKey: 'binDesigner.extraWallHeight',
    section: 'bd-dimensions',
    keywords: ['extra wall height', 'collar', 'taller walls', 'headroom'],
  },
  {
    id: 'opt-fractional-edge',
    labelKey: 'sidebar.halfUnitEdgePosition',
    section: 'bd-dimensions',
    keywords: ['fractional edge', 'half foot side', 'edge offset'],
  },
  // Overhang
  {
    id: 'opt-taper',
    labelKey: 'binDesigner.overhang.taper.title',
    section: 'bd-overhang',
    keywords: [
      'taper',
      'flare',
      'angled walls',
      'draft',
      'draft angle',
      'angled wall',
      'lean one wall',
    ],
  },
  // Shape
  {
    id: 'opt-custom-shape',
    labelKey: 'binDesigner.shape.customShape',
    section: 'bd-shape',
    keywords: [
      'custom shape',
      'l shape',
      't shape',
      'u shape',
      'footprint',
      'non-rectangular',
      'notch',
    ],
  },
  // Type
  {
    id: 'opt-font',
    labelKey: 'binDesigner.type.font',
    section: 'bd-type',
    keywords: ['font', 'typeface', 'family'],
  },
  {
    id: 'opt-text-mode',
    labelKey: 'binDesigner.textMode',
    section: 'bd-type',
    keywords: [
      'engrave',
      'emboss',
      'through cut',
      'deboss',
      'raised',
      'stencil',
      'flat',
      'flush',
      'inlay',
    ],
  },
  // Physical units
  {
    id: 'opt-grid-unit',
    labelKey: 'binDesigner.gridUnit',
    section: 'bd-dimensions',
    target: UNITS_TARGET,
    keywords: ['grid unit', 'cell size', 'pitch', 'module'],
  },
  {
    id: 'opt-height-unit',
    labelKey: 'binDesigner.heightUnit',
    section: 'bd-dimensions',
    target: UNITS_TARGET,
    keywords: ['height unit', 'z unit'],
  },
  // Print fit
  {
    id: 'opt-print-bed',
    labelKey: 'settings.printBed',
    section: 'bd-print-fit',
    target: PRINT_BED_TARGET,
    keywords: ['print bed', 'bed size', 'build plate', 'printer'],
  },
  {
    id: 'opt-nozzle',
    labelKey: 'settings.nozzleSize',
    section: 'bd-print-fit',
    target: NOZZLE_TARGET,
    keywords: ['nozzle', 'line width'],
  },
  // Print split
  {
    id: 'opt-split-to-fit-bed',
    labelKey: 'binDesigner.splitToFitBed',
    section: 'bd-print-fit',
    keywords: ['split', 'whole', 'one piece', 'no split', 'slicer', 'oversized', 'dovetail'],
  },
  {
    id: 'opt-split-connectors',
    labelKey: 'binDesigner.splitConnectors',
    section: 'bd-print-fit',
    keywords: ['split', 'connectors', 'dowel', 'pin', 'alignment', 'registration'],
  },
  {
    id: 'opt-wall-connectors',
    labelKey: 'binDesigner.splitWallConnectors',
    section: 'bd-print-fit',
    target: WALL_CONNECTORS_TARGET,
    keywords: ['wall connectors', 'key', 'joint', 'glue joint', 'lock'],
  },
];
