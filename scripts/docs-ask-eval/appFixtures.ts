/**
 * The app door's reader: a real layout, read and changed with the app's own
 * code, as the in-app panel does. That code imports the app through `@/`,
 * which this folder's tsconfig cannot resolve, so it loads at run time
 * (`docs:ask-eval` runs tsx with tsconfig.app.json) behind the small types
 * below.
 */
import type {
  CheckFinding,
  MyDesignData,
  MyDesignsData,
  MyLayoutData,
  ReadMyBaseplateData,
  PlanLayoutInput,
  ProposeBaseplateChangesData,
  ProposeChangesData,
  ProposeDesignChangesData,
  ReadMyCutoutsData,
} from '../../api/lib/agent/index.js';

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
}

interface AppCode {
  buildPlanLayout(input: PlanLayoutInput): { ok: boolean; value?: { layout: AppLayout } };
  summarizeLayout(layout: AppLayout): MyLayoutData;
  /** The design's read, open in the bin designer, as the panel sends it. */
  readDesign(design: AppDesign, layout: AppLayout | null): MyDesignData;
  listDesigns(design: AppDesign, layout: AppLayout | null): MyDesignsData;
  readBaseplate(layout: AppLayout | null): ReadMyBaseplateData;
  prepareChanges(open: { id: string; layout: AppLayout } | null, input: unknown): Prepared;
  appliedChanges(refs: Record<string, string>): ProposeChangesData;
  /** Baseplate changes on the layout's settings, as the panel runs them, and the layout after Apply. */
  prepareBaseplate(layout: AppLayout, input: unknown): PreparedBaseplate;
  withBaseplate(layout: AppLayout, params: unknown): AppLayout;
  /** The layout's checks, as /check runs them. */
  checkLayout(layout: AppLayout): CheckFinding[];
  /** The pockets of the open design, as read_my_cutouts reads them. */
  readCutouts(design: AppDesign | null): ReadMyCutoutsData;
  /** Design changes on the open design, or a new one, with the bin designer's own checks. */
  prepareDesign(design: AppDesign | null, input: unknown): PreparedDesign;
}

export type PreparedDesign =
  | {
      kind: 'preview';
      target: 'open' | 'new';
      name: string | null;
      params: Record<string, unknown>;
      changes: readonly unknown[];
    }
  | { kind: 'refused'; data: ProposeDesignChangesData }
  | { kind: 'invalid' };

type Settings = Record<string, unknown>;

/** The designer's rules for a design change, as the app builds them. */
type DesignRules = Readonly<Record<'migrate' | 'check' | 'defaults' | 'write' | 'limits', unknown>>;

interface DesignChangeCode {
  prepareDesignChanges(open: Settings | null, input: unknown, rules: DesignRules): PreparedDesign;
}

interface DesignRulesCode {
  designRules(options: {
    defaults: () => Settings;
    t: (key: string, vars?: Record<string, unknown>) => string;
  }): DesignRules;
}

type PreparedBaseplate =
  | { kind: 'preview'; params: unknown }
  | { kind: 'refused'; data: ProposeBaseplateChangesData }
  | { kind: 'invalid' };

interface BaseplateCode {
  prepareBaseplateChanges(stored: unknown, input: unknown, drawer?: unknown): PreparedBaseplate;
}

// Computed paths, so the type-check of this folder does not follow them.
const SOURCES = ['src/shared/plan/buildPlanLayout.ts', 'src/agent/reader/readers.ts'];
const CHANGES = 'src/agent/reader/changes.ts';
const BASEPLATE = ['src/agent/reader/baseplateChanges.ts', 'src/agent/reader/layoutChecks.ts'];
const DESIGN_CHANGES = [
  'src/agent/reader/designChanges.ts',
  'src/shell/AskAi/adapters/designRules.ts',
  'src/i18n/locales/en.ts',
  'src/agent/reader/cutouts.ts',
  'src/features/bin-designer/utils/binDimensions.ts',
];
const DESIGNS = [
  'src/agent/reader/designs.ts',
  'src/features/bin-designer/constants/defaults.ts',
  'src/features/bin-designer/constants/paramMigration.ts',
];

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
      dimensions,
    ] = (await Promise.all(
      [...SOURCES, CHANGES, ...DESIGNS, ...BASEPLATE, ...DESIGN_CHANGES].map(
        (file) => import(new URL(file, root).href)
      )
    )) as [
      Pick<AppCode, 'buildPlanLayout'>,
      Pick<AppCode, 'summarizeLayout'>,
      AppCode,
      DesignCode,
      { DEFAULT_BIN_PARAMS: Record<string, unknown> },
      { migrateParams(params: unknown): unknown },
      BaseplateCode,
      { checkLayout(layout: unknown): CheckFinding[] },
      DesignChangeCode,
      DesignRulesCode,
      { default: Readonly<Record<string, string>> },
      { readCutouts(open: unknown): ReadMyCutoutsData },
      { cutoutInterior(params: unknown): { innerW: number; innerD: number } },
    ];
    // The designer's checks word their errors for the reader; the model reads them in English.
    const english = (key: string, vars?: Record<string, unknown>): string =>
      (en.default[key] ?? key).replace(/\{(\w+)\}/g, (_, name: string) =>
        String(vars?.[name] ?? '')
      );
    const rules = shared.designRules({
      defaults: () => ({ ...defaults.DEFAULT_BIN_PARAMS }),
      t: english,
    });
    type Plain = { baseplateParams?: unknown; drawer?: unknown };
    const params = (design: AppDesign): unknown =>
      migration.migrateParams({ ...defaults.DEFAULT_BIN_PARAMS, ...design.settings });
    const open = (design: AppDesign) => ({
      id: design.id,
      name: design.name,
      params: params(design),
    });
    return {
      buildPlanLayout: plan.buildPlanLayout,
      summarizeLayout: readers.summarizeLayout,
      readDesign: (design, layout) =>
        designs.summarizeDesign(open(design), { open: true, modified: MODIFIED, layout }),
      listDesigns: (design, layout) =>
        designs.summarizeDesigns(
          [{ id: design.id, name: design.name, updatedAt: MODIFIED, params: params(design) }],
          open(design),
          layout
        ),
      readBaseplate: (layout) => ({
        baseplate: layout === null ? null : designs.summarizeBaseplate(layout),
      }),
      prepareChanges: changes.prepareChanges,
      appliedChanges: changes.appliedChanges,
      prepareBaseplate: (layout, input) =>
        baseplate.prepareBaseplateChanges(
          (layout as unknown as Plain).baseplateParams ?? DEFAULT_PLATE,
          input,
          (layout as unknown as Plain).drawer
        ),
      withBaseplate: (layout, params) =>
        ({ ...(layout as unknown as Plain), baseplateParams: params }) as unknown as AppLayout,
      checkLayout: (layout) => checks.checkLayout(layout),
      readCutouts: (design) => {
        if (design === null) return cutouts.readCutouts(null);
        const settings = params(design);
        const { innerW, innerD } = dimensions.cutoutInterior(settings);
        return cutouts.readCutouts({
          ...open(design),
          board: {
            width: innerW,
            depth: innerD,
            shaped: false,
            solid: (settings as { style?: unknown }).style === 'solid',
          },
        });
      },
      prepareDesign: (design, input) =>
        designChanges.prepareDesignChanges(
          design === null ? null : (params(design) as Settings),
          input,
          rules
        ),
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

/** The open layout's id in the app, which a change set must name. */
export const OPEN_LAYOUT_ID = 'workbench';

/** A small screw bin with a label tab, open in the bin designer. */
export const SCREW_BIN: AppDesign = {
  id: 'screw-bin',
  name: 'Screw bin',
  settings: { width: 2, depth: 1, height: 6, label: { enabled: true } },
};

const pocket = (id: string, label: string, x: number, width: number, depth: number) => ({
  id,
  shape: 'rectangle',
  x,
  y: 6,
  width,
  depth,
  cutDepth: 20,
  rotation: 0,
  cornerRadius: 2,
  label,
  groupId: null,
});

/** A three-unit tool tray with three pockets on its floor, open in the bin designer. */
export const TOOL_TRAY: AppDesign = {
  id: 'tool-tray',
  name: 'Tool tray',
  settings: {
    width: 3,
    depth: 1,
    height: 6,
    style: 'solid',
    base: { solid: true },
    cutouts: [
      pocket('c1', 'Pliers', 4, 40, 22),
      pocket('c2', 'Cutters', 48, 32, 22),
      pocket('c3', 'Tweezers', 84, 12, 26),
    ],
  },
};
