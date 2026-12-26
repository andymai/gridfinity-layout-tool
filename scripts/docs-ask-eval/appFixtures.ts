/**
 * The app door's reader: a real layout, read and changed with the app's own
 * code, as the in-app panel does. That code imports the app through `@/`,
 * which this folder's tsconfig cannot resolve, so it loads at run time
 * (`docs:ask-eval` runs tsx with tsconfig.app.json) behind the small types
 * below.
 */
import type {
  ChangeFinding,
  CheckFinding,
  MyDesignData,
  MyDesignsData,
  MyLayoutData,
  MySettingsData,
  ReadMyBaseplateData,
  PlanLayoutInput,
  ProposeBaseplateChangesData,
  WholeCellGrid,
  ProposeAppearanceChangesData,
  ProposeChangesData,
  ProposeCutoutChangesData,
  ProposeDesignChangesData,
  ReadMyCutoutsData,
  RenameItemData,
} from '../../api/_lib/agent/index.js';

/** A layout as the app stores it; the eval only passes it between these calls. */
export type AppLayout = { readonly __layout: unique symbol };

type Prepared =
  | { kind: 'preview'; result: { layout: AppLayout; refs: Record<string, string> } }
  | { kind: 'refused'; data: ProposeChangesData }
  | { kind: 'unavailable' };

/** A bin design as the designer holds it: the designer's defaults with the case's settings over them. */
export interface AppDesign {
  readonly id: string;
  readonly name: string;
  readonly settings: Readonly<Record<string, unknown>>;
  /** What the bin designer shows about it. */
  readonly screen?: MyDesignData['screen'];
}

interface AppCode {
  buildPlanLayout(input: PlanLayoutInput): { ok: boolean; value?: { layout: AppLayout } };
  summarizeLayout(layout: AppLayout): MyLayoutData;
  /** The design's read, open in the bin designer, as the panel sends it. */
  readDesign(design: AppDesign, layout: AppLayout | null, open?: boolean): MyDesignData;
  listDesigns(
    design: AppDesign,
    layout: AppLayout | null,
    others?: readonly AppDesign[]
  ): MyDesignsData;
  readBaseplate(layout: AppLayout | null): ReadMyBaseplateData;
  /** `designs` are the saved designs that a change can link a bin to. */
  prepareChanges(
    open: { id: string; layout: AppLayout; plan?: true } | null,
    input: unknown,
    designs?: readonly AppDesign[]
  ): Prepared;
  appliedChanges(refs: Record<string, string>): ProposeChangesData;
  /** Baseplate changes on the layout's settings, as the panel runs them, and the layout after Apply. */
  prepareBaseplate(layout: AppLayout, input: unknown): PreparedBaseplate;
  withBaseplate(
    layout: AppLayout,
    params: unknown,
    shift?: GridShift,
    lowProfileBase?: boolean,
    /** Set for a change that centers the grid, which also fits the bins to it. */
    centered?: { readonly drawer: DrawerResize | null }
  ): AppLayout;
  /** The layout with its drawer cut to a custom shape, as the shape editor saves it. */
  withOutline(layout: AppLayout, vertices: readonly DrawerVertex[]): AppLayout;
  /** The layout's checks, as /check runs them. */
  checkLayout(layout: AppLayout, designs?: readonly AppDesign[]): CheckFinding[];
  checkLayoutChange(
    after: AppLayout,
    before: AppLayout,
    designs?: readonly AppDesign[]
  ): ChangeFinding[];
  withOverlap(layout: AppLayout, overlap: BinOverlap): AppLayout;
  /** Design changes on the open design, or a new one, with the bin designer's own checks. */
  prepareDesign(design: AppDesign | null, input: unknown): PreparedDesign;
  /** The design's settings as the bin designer holds them. */
  designParams(design: AppDesign): Settings;
  /** The open design's pockets, as read_my_cutouts reads them in the panel. */
  readCutouts(design: AppDesign): ReadMyCutoutsData;
  /** Pocket changes on settings, with the cutout editor's rules, as the MCP design_bin tool runs them. */
  changePockets(settings: Settings, set: readonly unknown[]): PocketsResult;
  /** Raised shape changes on settings, with the raised board's rules and the panel's lock. */
  changeRaised(settings: Settings, set: readonly unknown[]): PocketsResult;
  /** A fresh device's values: a case does not set its own. */
  appSettings(): AppSettings;
  prepareAppearance(settings: AppSettings, input: unknown): PreparedAppearance;
  readSettings(settings: AppSettings): MySettingsData;
  prepareRename(items: NamedItems, input: unknown): PreparedRename;
  withName(layout: AppLayout, name: string): AppLayout;
}

interface NamedItems {
  readonly layouts: readonly { readonly id: string; readonly name: string }[];
  readonly designs: readonly { readonly id: string; readonly name: string }[];
}

export type PreparedRename =
  | {
      kind: 'preview';
      renames: readonly { kind: 'layout' | 'design'; id: string; from: string; to: string }[];
    }
  | { kind: 'refused'; data: RenameItemData };

interface RenameCode {
  prepareRename(items: NamedItems, input: unknown): PreparedRename;
}

export type AppSettings = Readonly<Record<string, unknown>>;

export type PreparedAppearance =
  | { kind: 'preview'; next: AppSettings; changes: readonly unknown[] }
  | { kind: 'refused'; data: ProposeAppearanceChangesData };

interface SettingsCode {
  DEFAULT_SETTINGS: unknown;
}

interface CatalogCode {
  catalogValues(settings: unknown): AppSettings;
}

interface AppearanceCode {
  prepareAppearanceChanges(current: AppSettings, input: unknown): PreparedAppearance;
}

type Applied = Extract<ProposeCutoutChangesData, { outcome: 'applied' }>;
type Refused = Extract<ProposeCutoutChangesData, { outcome: 'refused' }>;

export type PocketsResult =
  | { ok: true; value: Omit<Applied, 'outcome'> & { params: Settings } }
  | { ok: false; error: Omit<Refused, 'outcome'> };

interface PocketCode {
  readCutouts(open: {
    id: string | null;
    name: string;
    params: unknown;
    board: { width: number; depth: number; shaped: boolean; solid: boolean };
  }): ReadMyCutoutsData;
}

interface PocketDomain {
  changePockets(
    settings: Settings,
    set: readonly { readonly path: string; readonly value: unknown }[]
  ): PocketsResult;
}

type Change = { readonly path: string; readonly value: unknown };

interface RaisedCode {
  prepareRaisedChanges(
    open: Settings,
    set: readonly Change[],
    rules: { raised: unknown; design: DesignRules; newId(): string }
  ):
    | { kind: 'preview'; params: Settings; rows: readonly { kind: 'add' | 'change' | 'remove' }[] }
    | { kind: 'refused'; data: { path: string | null; reason: string } };
}

interface RaisedRulesCode {
  raisedRules(lock: (params: unknown) => string | null): unknown;
}

interface LockCode {
  raisedShapesLock(params: unknown, t: (key: string) => string): string | null | undefined;
}

interface BoardCode {
  cutoutInterior(params: unknown): { innerW: number; innerD: number };
}

export type PreparedDesign =
  | {
      kind: 'preview';
      target: 'open' | 'new' | 'copy';
      name: string | null;
      params: Record<string, unknown>;
      changes: readonly unknown[];
      more?: readonly { name: string; params: Record<string, unknown> }[];
    }
  | { kind: 'refused'; data: ProposeDesignChangesData };

type Settings = Record<string, unknown>;

/** The designer's rules for a design change, as the app builds them. */
type DesignRules = Readonly<
  Record<'migrate' | 'check' | 'defaults' | 'write' | 'limits' | 'shape', unknown>
>;

interface DesignChangeCode {
  prepareDesignChanges(open: Settings | null, input: unknown, rules: DesignRules): PreparedDesign;
}

interface DesignRulesCode {
  designRules(options: {
    defaults: () => Settings;
    t: (key: string, vars?: Readonly<Record<string, string | number>>) => string;
  }): DesignRules;
}

type GridShift = { readonly x: number; readonly y: number };

export interface BinOverlap {
  readonly bin: string;
  readonly onto: string;
}

interface Membered {
  readonly finding: CheckFinding;
}

interface RegistryEntry {
  readonly slant?: object;
  readonly socketless?: boolean;
  readonly splitToFitBed?: false;
  readonly overhangMm?: object;
}

type LinkedOf = (design: string) => { keptWhole: boolean; overhang?: object } | undefined;

interface LayoutCheckCode {
  checkOpenLayout(layout: unknown, linkedOf: LinkedOf): CheckFinding[];
  checkOpenLayoutMembers(layout: unknown, linkedOf: LinkedOf): Membered[];
}

interface RegistryCode {
  registryParamsEntry(design: {
    id: string;
    name: string;
    updatedAt: string;
    params: unknown;
  }): RegistryEntry | null;
}

interface LinkedFactsCode {
  registerLinkedSlantResolver(resolver: ((design: string) => object | undefined) | null): void;
}

interface DrawerResize {
  readonly width: number;
  readonly depth: number;
  readonly shiftBins?: { readonly x: number; readonly y: number };
}

interface PlateWrites {
  readonly params: unknown;
  readonly drawer: DrawerResize | null;
  readonly lowProfileBase?: boolean;
}

interface CenteringCode {
  centeredLayout(layout: unknown, writes: PlateWrites): AppLayout;
  stashedByWholeCells(layout: unknown, whole: PlateWrites, even: PlateWrites): number;
}

type PreparedBaseplate =
  | {
      kind: 'preview';
      params: unknown;
      shift?: GridShift;
      lowProfileBase?: boolean;
      drawer?: DrawerResize;
      wholeCells?: WholeCellGrid;
    }
  | { kind: 'refused'; data: ProposeBaseplateChangesData };

interface BaseplateCode {
  prepareBaseplateChanges(
    stored: unknown,
    input: unknown,
    drawer?: unknown,
    shiftContext?: {
      drawer: unknown;
      gridUnitMm: number;
      gridUnitMmY: number;
      stashedBy: (whole: PlateWrites, even: PlateWrites) => number;
    },
    lowProfileContext?: {
      lowProfileBase: boolean | undefined;
      snapClipFits: (params: unknown) => boolean;
    }
  ): PreparedBaseplate;
}

// Computed paths, so the type-check of this folder does not follow them.
const SOURCES = ['src/shared/plan/buildPlanLayout.ts', 'src/agent/reader/readers.ts'];
const CHANGES = 'src/agent/reader/changes.ts';
const BASEPLATE = ['src/agent/changes/baseplateChanges.ts', 'src/agent/changes/layoutChecks.ts'];
const DESIGN_CHANGES = [
  'src/agent/changes/designChanges.ts',
  'src/features/bin-designer/utils/designRules.ts',
  'src/i18n/locales/en.ts',
];
const DESIGNS = [
  'src/agent/reader/designs.ts',
  'src/features/bin-designer/constants/defaults.ts',
  'src/features/bin-designer/constants/paramMigration.ts',
];
const POCKETS = [
  'src/agent/reader/cutouts.ts',
  'src/features/bin-designer/domain.ts',
  'src/shared/utils/binDimensions.ts',
  'src/shared/utils/cellMask.ts',
];
const SETTINGS = [
  'src/core/store/settings.types.ts',
  'src/shared/schema/settingsCatalog.ts',
  'src/agent/changes/appearanceChanges.ts',
  'src/core/storage/index.ts',
];
const RAISED = [
  'src/agent/reader/raisedChanges.ts',
  'src/features/bin-designer/utils/raisedRules.ts',
  'src/features/bin-designer/utils/controlLocks.ts',
];
const FINDING_DIFF = 'src/agent/changes/findingDiff.ts';
const RENAME = 'src/agent/reader/renameItem.ts';
const BASEPLATE_DOMAIN = 'src/features/baseplate/domain.ts';
const CENTERING = 'src/shared/utils/stashedBins.ts';
const LINKED_FACTS = [
  'src/features/bin-designer/store/customBinRegistry.ts',
  'src/shared/utils/linkedDesignFacts.ts',
];
const EVAL_NOZZLE_MM = 0.4;

interface DesignCode {
  summarizeDesign(
    design: { id: string; name: string; params: unknown },
    options: { open: boolean; modified?: string; layout: unknown }
  ): MyDesignData;
  summarizeDesigns(
    designs: readonly unknown[],
    open: { id: string; name: string; params: unknown },
    layout: unknown
  ): MyDesignsData;
  summarizeBaseplate(layout: unknown): NonNullable<ReadMyBaseplateData['baseplate']>;
}

const MODIFIED = '2026-11-20T10:00:00.000Z';
// A plan builds its layout with these settings, so a layout without its own reads them.
const DEFAULT_PLATE = {
  magnetHoles: false,
  magnetDiameter: 6.5,
  magnetDepth: 2,
  paddingLeft: 0,
  paddingRight: 0,
  paddingFront: 0,
  paddingBack: 0,
  lightweight: true,
  solidFloor: false,
  solidFloorThickness: 0.8,
};

let loaded: Promise<AppCode> | null = null;

export function appCode(): Promise<AppCode> {
  loaded ??= (async () => {
    const root = new URL('../../', import.meta.url);
    const [
      plan,
      readers,
      changes,
      designs,
      defaults,
      migration,
      baseplate,
      checks,
      designChanges,
      shared,
      en,
      cutouts,
      domain,
      board,
      mask,
      settings,
      catalog,
      appearance,
      stored,
      findingDiff,
      rename,
      plateDomain,
      raisedChanges,
      raisedRules,
      locks,
      centering,
      registry,
      linkedFacts,
    ] = (await Promise.all(
      [
        ...SOURCES,
        CHANGES,
        ...DESIGNS,
        ...BASEPLATE,
        ...DESIGN_CHANGES,
        ...POCKETS,
        ...SETTINGS,
        FINDING_DIFF,
        RENAME,
        BASEPLATE_DOMAIN,
        ...RAISED,
        CENTERING,
        ...LINKED_FACTS,
      ].map((file) => import(new URL(file, root).href))
    )) as [
      Pick<AppCode, 'buildPlanLayout'>,
      Pick<AppCode, 'summarizeLayout'> & { summarizeSettings(settings: unknown): MySettingsData },
      Pick<AppCode, 'prepareChanges' | 'appliedChanges'>,
      DesignCode,
      { DEFAULT_BIN_PARAMS: Record<string, unknown> },
      { migrateParams(params: unknown): unknown },
      BaseplateCode,
      LayoutCheckCode,
      DesignChangeCode,
      DesignRulesCode,
      { default: Readonly<Record<string, string>> },
      PocketCode,
      PocketDomain,
      BoardCode,
      { isPartialMask(mask: unknown): boolean },
      SettingsCode,
      CatalogCode,
      AppearanceCode,
      { printerSettingsFrom(stored: unknown): unknown },
      { addedFindings(before: readonly Membered[], after: readonly Membered[]): Membered[] },
      RenameCode,
      {
        lowProfileConnectorsFit(layout: unknown, params: unknown, nozzleSizeMm: number): boolean;
      },
      RaisedCode,
      RaisedRulesCode,
      LockCode,
      CenteringCode,
      RegistryCode,
      LinkedFactsCode,
    ];
    // The designer's checks word their errors for the reader; the model reads them in English.
    const english = (
      key: string,
      vars?: Readonly<Partial<Record<string, string | number>>>
    ): string =>
      (en.default[key] ?? key).replace(/\{(\w+)\}/g, (_, name: string) =>
        String(vars?.[name] ?? '')
      );
    const rules = {
      ...shared.designRules({
        defaults: () => ({ ...defaults.DEFAULT_BIN_PARAMS }),
        t: english,
      }),
      layoutTools: true,
    };
    type Plain = {
      baseplateParams?: unknown;
      drawer: Readonly<Record<string, unknown>>;
      gridUnitMm: number;
      gridUnitMmY?: number;
      lowProfileBase?: boolean;
    };
    const params = (design: AppDesign): unknown =>
      migration.migrateParams({ ...defaults.DEFAULT_BIN_PARAMS, ...design.settings });
    const open = (design: AppDesign) => ({
      id: design.id,
      name: design.name,
      params: params(design),
      screen: design.screen,
    });
    // The resolver is global and the cases run side by side, so it holds only for a synchronous call.
    const withDesigns = <T>(designs: readonly AppDesign[], run: (linkedOf: LinkedOf) => T): T => {
      const entries = new Map(
        designs.map((design) => [
          design.id,
          registry.registryParamsEntry({
            id: design.id,
            name: design.name,
            updatedAt: MODIFIED,
            params: params(design),
          }),
        ])
      );
      linkedFacts.registerLinkedSlantResolver((id) => {
        const entry = entries.get(id);
        return entry
          ? { ...entry, ...entry.slant, flatBase: entry.socketless === true }
          : undefined;
      });
      try {
        return run((id) => {
          const entry = entries.get(id);
          if (!entry) return undefined;
          const { splitToFitBed, overhangMm } = entry;
          return {
            keptWhole: splitToFitBed === false,
            ...(overhangMm ? { overhang: { ...overhangMm, enabled: true } } : {}),
          };
        });
      } finally {
        linkedFacts.registerLinkedSlantResolver(null);
      }
    };
    return {
      buildPlanLayout: plan.buildPlanLayout,
      summarizeLayout: readers.summarizeLayout,
      readDesign: (design, layout, isOpen = true) =>
        designs.summarizeDesign(open(design), { open: isOpen, modified: MODIFIED, layout }),
      listDesigns: (design, layout, others = []) =>
        designs.summarizeDesigns(
          [design, ...others].map((saved) => ({
            id: saved.id,
            name: saved.name,
            updatedAt: MODIFIED,
            params: params(saved),
          })),
          open(design),
          layout
        ),
      readBaseplate: (layout) => ({
        baseplate: layout === null ? null : designs.summarizeBaseplate(layout),
      }),
      prepareChanges: (layout, input, saved = []) =>
        withDesigns(saved, () => changes.prepareChanges(layout, input)),
      appliedChanges: changes.appliedChanges,
      prepareBaseplate: (layout, input) => {
        const plain = layout as unknown as Plain;
        return baseplate.prepareBaseplateChanges(
          plain.baseplateParams ?? DEFAULT_PLATE,
          input,
          plain.drawer,
          {
            drawer: plain.drawer,
            gridUnitMm: plain.gridUnitMm,
            gridUnitMmY: plain.gridUnitMmY ?? plain.gridUnitMm,
            stashedBy: (whole, even) => centering.stashedByWholeCells(plain, whole, even),
          },
          {
            lowProfileBase: plain.lowProfileBase,
            snapClipFits: (proposed) =>
              plateDomain.lowProfileConnectorsFit(plain, proposed, EVAL_NOZZLE_MM),
          }
        );
      },
      withBaseplate: (layout, params, shift, lowProfileBase, centered) => {
        if (centered !== undefined) {
          return centering.centeredLayout(layout, { params, lowProfileBase, ...centered });
        }
        const plain = layout as unknown as Plain;
        const drawer =
          shift === undefined
            ? plain.drawer
            : { ...plain.drawer, gridShiftX: shift.x, gridShiftY: shift.y };
        const next: Plain = { ...plain, baseplateParams: params, drawer };
        if (lowProfileBase === true) next.lowProfileBase = true;
        if (lowProfileBase === false) delete next.lowProfileBase;
        return next as unknown as AppLayout;
      },
      withOutline: (layout, vertices) => {
        const plain = layout as unknown as Plain;
        return {
          ...plain,
          drawer: { ...plain.drawer, outline: { vertices } },
        } as unknown as AppLayout;
      },
      checkLayout: (layout, saved = []) =>
        withDesigns(saved, (linkedOf) => checks.checkOpenLayout(layout, linkedOf)),
      checkLayoutChange: (after, before, saved = []) =>
        withDesigns(saved, (linkedOf) => {
          const found = checks.checkOpenLayoutMembers(after, linkedOf);
          const added = new Set(
            findingDiff.addedFindings(checks.checkOpenLayoutMembers(before, linkedOf), found)
          );
          return found.map((one) => ({ ...one.finding, added: added.has(one) }));
        }),
      withOverlap: (layout, overlap) => {
        type Placed = { label: string; x: number; y: number; layerId: string };
        const plain = layout as unknown as { bins: readonly Placed[] };
        const onto = plain.bins.find((bin) => bin.label === overlap.onto);
        if (onto === undefined) throw new Error(`No bin ${overlap.onto} to overlap`);
        const bins = plain.bins.map((bin) =>
          bin.label === overlap.bin ? { ...bin, x: onto.x, y: onto.y, layerId: onto.layerId } : bin
        );
        return { ...plain, bins } as unknown as AppLayout;
      },
      prepareDesign: (design, input) =>
        designChanges.prepareDesignChanges(
          design === null ? null : (params(design) as Settings),
          input,
          rules
        ),
      designParams: (design) => params(design) as Settings,
      readCutouts: (design) => {
        const settings = params(design) as { cellMask?: unknown; base: { solid: boolean } };
        const { innerW, innerD } = board.cutoutInterior(settings);
        return cutouts.readCutouts({
          id: design.id,
          name: design.name,
          params: settings,
          board: {
            width: innerW,
            depth: innerD,
            shaped: mask.isPartialMask(settings.cellMask),
            solid: settings.base.solid,
          },
        });
      },
      changePockets: (settings, set) =>
        domain.changePockets(
          settings,
          set as readonly { readonly path: string; readonly value: unknown }[]
        ),
      changeRaised: (settings, set) => {
        const taken = new Set(
          ((settings.raisedShapes as readonly { id: string }[] | undefined) ?? []).map((c) => c.id)
        );
        let made = 0;
        const prepared = raisedChanges.prepareRaisedChanges(settings, set as readonly Change[], {
          raised: raisedRules.raisedRules((p) => locks.raisedShapesLock(p, english) ?? null),
          design: rules,
          newId: () => {
            do made += 1;
            while (taken.has(`raised-${made}`));
            return `raised-${made}`;
          },
        });
        if (prepared.kind === 'refused') {
          return { ok: false, error: { path: prepared.data.path, reason: prepared.data.reason } };
        }
        const count = (kind: 'add' | 'change' | 'remove'): number =>
          prepared.rows.filter((row) => row.kind === kind).length;
        return {
          ok: true,
          value: {
            params: prepared.params,
            added: count('add'),
            changed: count('change'),
            removed: count('remove'),
          },
        };
      },
      appSettings: () => catalog.catalogValues(settings.DEFAULT_SETTINGS),
      prepareAppearance: (current, input) => appearance.prepareAppearanceChanges(current, input),
      readSettings: (current) => readers.summarizeSettings(stored.printerSettingsFrom(current)),
      prepareRename: (items, input) => rename.prepareRename(items, input),
      withName: (layout, name) =>
        ({ ...(layout as unknown as object), name }) as unknown as AppLayout,
    };
  })();
  return loaded;
}

/** The workbench drawer: 8 x 5, with room left at the back right. */
export const WORKBENCH: PlanLayoutInput = {
  title: 'Workbench drawer',
  grid: { width: 8, depth: 5, height: 9 },
  categories: ['Tools', 'Screws', 'Supplies'],
  bins: [
    { label: 'Pliers', width: 3, depth: 2, height: 3, category: 'Tools' },
    { label: 'Hex keys', width: 3, depth: 1, height: 3, category: 'Tools' },
    { label: 'Tape measure', width: 2, depth: 2, height: 6, category: 'Tools' },
    { label: 'M4 screws', width: 1, depth: 1, height: 3, category: 'Screws' },
    { label: 'M5 screws', width: 1, depth: 1, height: 3, category: 'Screws' },
    { label: 'Glue', width: 2, depth: 1, height: 3, category: 'Supplies' },
    { label: 'Zip ties', width: 2, depth: 2, height: 3, category: 'Supplies' },
  ],
};

/** A corner of a drawer shape, in mm from the front-left corner. */
export interface DrawerVertex {
  readonly x: number;
  readonly y: number;
}

/** The workbench drawer cut to an L: the free 2 x 2 at the back right is outside it. */
export const WORKBENCH_L_SHAPE: readonly DrawerVertex[] = [
  { x: 0, y: 0 },
  { x: 336, y: 0 },
  { x: 336, y: 126 },
  { x: 252, y: 126 },
  { x: 252, y: 210 },
  { x: 0, y: 210 },
];

/** The open layout's id in the app, which a change set must name. */
export const OPEN_LAYOUT_ID = 'workbench';

export const PLAN_PREVIEW_ID = '__shared_preview__';

export function openedLayout(
  layout: AppLayout,
  unsavedPlan: boolean
): { id: string; layout: AppLayout; plan?: true } {
  return unsavedPlan ? { id: PLAN_PREVIEW_ID, layout, plan: true } : { id: OPEN_LAYOUT_ID, layout };
}

export const TOOL_PLAN: PlanLayoutInput = {
  title: 'Tool drawer',
  grid: { width: 7, depth: 6, height: 9 },
  categories: ['Tools', 'Screws'],
  bins: [
    { label: 'Long bin', width: 2, depth: 6, height: 3, category: 'Tools', turn: false },
    { label: 'M3 screws', width: 1, depth: 1, height: 3, category: 'Screws' },
    { label: 'M4 screws', width: 1, depth: 1, height: 3, category: 'Screws' },
    { label: 'Washers', width: 1, depth: 1, height: 3, category: 'Screws' },
    { label: 'Nuts', width: 1, depth: 1, height: 3, category: 'Screws' },
    { label: 'Hex keys', width: 3, depth: 2, height: 3, category: 'Tools' },
  ],
};

export function createdDesigns(
  name: string | null,
  settings: Readonly<Record<string, unknown>>,
  more: readonly { name: string; params: Record<string, unknown> }[] = []
): [AppDesign, ...AppDesign[]] {
  return [
    { id: 'new-design', name: name ?? 'Untitled', settings },
    ...more.map((design, index) => ({
      id: `new-design-${index + 2}`,
      name: design.name,
      settings: design.params,
    })),
  ];
}

export const THREE_SIZES: PlanLayoutInput = {
  title: 'Craft drawer',
  grid: { width: 6, depth: 4, height: 9 },
  categories: ['Craft'],
  bins: [
    { label: 'Beads', width: 1, depth: 1, height: 3, category: 'Craft' },
    { label: 'Buttons', width: 1, depth: 1, height: 3, category: 'Craft' },
    { label: 'Thread', width: 2, depth: 1, height: 3, category: 'Craft' },
    { label: 'Ribbon', width: 2, depth: 1, height: 3, category: 'Craft' },
    { label: 'Scissors', width: 2, depth: 2, height: 3, category: 'Craft' },
  ],
};

/** A small screw bin with a label tab, open in the bin designer. */
export const SCREW_BIN: AppDesign = {
  id: 'screw-bin',
  name: 'Screw bin',
  settings: { width: 2, depth: 1, height: 6, label: { enabled: true } },
};

/** Its front left compartment is selected, which the app calls Compartment 4. */
export const SIX_ROOM_BIN: AppDesign = {
  id: 'six-room-bin',
  name: 'Cable bin',
  settings: {
    width: 3,
    depth: 2,
    height: 6,
    compartments: { cols: 3, rows: 2, thickness: 1.2, cells: [0, 1, 2, 3, 4, 5] },
  },
  screen: {
    build: 'built',
    failure: null,
    warnings: [],
    moreWarnings: 0,
    locked: [],
    selected: {
      name: 'Compartment 4',
      compartments: [{ id: 0, columns: [1, 1], rows: [1, 1] }],
      pockets: [],
    },
  },
};

// changePockets refuses any change on a bin that is not solid.
const SOLID = { style: 'solid', base: { solid: true } } as const;

const pocket = (
  fields: { id: string; shape: string; label: string } & Record<string, unknown>
): Record<string, unknown> => ({
  rotation: 0,
  cornerRadius: 0,
  groupId: null,
  ...fields,
});

export const BOWL_BIN: AppDesign = {
  id: 'bowl-bin',
  name: 'Bowl bin',
  settings: {
    width: 2,
    depth: 2,
    height: 6,
    ...SOLID,
    cutouts: [
      pocket({
        id: 'bowl',
        shape: 'circle',
        label: 'Bowl',
        x: 12,
        y: 12,
        width: 60,
        depth: 60,
        cutDepth: 20,
      }),
    ],
  },
};

export const SPOON_BIN: AppDesign = {
  id: 'spoon-bin',
  name: 'Spoon bin',
  settings: {
    width: 4,
    depth: 1,
    height: 6,
    ...SOLID,
    cutouts: [
      pocket({
        id: 'spoon',
        shape: 'slot',
        label: 'Spoon',
        x: 8,
        y: 5,
        width: 150,
        depth: 28,
        cutDepth: 12,
      }),
    ],
  },
};
