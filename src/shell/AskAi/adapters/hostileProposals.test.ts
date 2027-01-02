import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { BrowserCall, PreparedCall } from '@/agent/client/session';
import {
  OPEN_COPY_SETTINGS,
  OPEN_EXPORT,
  PROPOSE_APPEARANCE_CHANGES,
  PROPOSE_BASEPLATE_CHANGES,
  PROPOSE_CHANGES,
  PROPOSE_CUTOUT_CHANGES,
  PROPOSE_DESIGN_CHANGES,
  RENAME_ITEM,
  CREATE_BIN_DESIGNS,
  createBinDesignsData,
  SEND_REPORT,
  sendReportData,
  MANAGE_ITEM,
  manageItemData,
  SETTINGS_CATALOG,
  isSpaceMouseSetting,
  openCopySettingsData,
  openExportData,
  proposeAppearanceChangesData,
  proposeBaseplateChangesData,
  proposeChangesData,
  proposeCutoutChangesData,
  proposeDesignChangesData,
  renameItemData,
} from '@/agent/contract';
import type { SettingsCatalogEntry, SpaceMouseCatalogValues } from '@/agent/contract';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { commandBus } from '@/core/cqrs';
import { OK, isOk, ok } from '@/core/result';
import { createLayoutEntry, saveLayoutAsync, saveLibraryOverStored } from '@/core/storage';
import { createCqrsMutations } from '@/core/cqrs/integration/mutationsAdapter';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import {
  useHalfGridModeStore,
  useLabsStore,
  useLayoutStore,
  useLibraryStore,
  useSettingsStore,
} from '@/core/store';
import { binId, designId, gridUnits, heightUnits, layoutId, mm } from '@/core/types';
import type { DrawerOutline, Layout, LayoutLibrary, StoredBaseplateParams } from '@/core/types';
import {
  applyAppearanceCall,
  catalogSettings,
  showAppearancePreview,
} from '@/features/ask-ai/utils/appearanceCalls';
import { applyBaseplateCall } from '@/features/ask-ai/utils/baseplateCalls';
import { applyChange, prepareCalls } from '@/features/ask-ai/utils/browserCalls';
import { registerBinDesignMaker } from '@/features/ask-ai/adapter';
import { applyBinDesignsCall } from '@/features/ask-ai/utils/binDesignCalls';
import { applyReportCall } from '@/features/ask-ai/utils/reportCalls';
import { applyRenameCall } from '@/features/ask-ai/utils/renameCalls';
import type { ManageActions } from '@/features/ask-ai/utils/manageCalls';
import { applyDeleteCall } from '@/features/ask-ai/utils/deleteCalls';
import { applyManageCall } from '@/features/ask-ai/utils/manageCalls';
import {
  isPreviewShowing,
  useBaseplatePageStore,
} from '@/features/baseplate/store/baseplatePageStore';
import { saveDesign, useDesignerStore } from '@/features/bin-designer';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import type { BinParams } from '@/features/bin-designer/types';
import { closeDesignerDb } from '@/features/bin-designer/storage/DesignerStorage';
import type { Mutations } from '@/shared/contexts';
import { registerLinkedSlantResolver } from '@/shared/utils/placedSlant';
import { isAppearancePreviewShown, setAppearancePreview } from '@/shared/hooks/appearancePreview';
import { USER_SETTINGS_PATHS, catalogPatch } from '@/shared/schema/settingsCatalog';
import { readSpaceMouseCatalog, writeSpaceMouseCatalog } from '@/shared/spacemouse/catalogSettings';
import { useSpaceMouseStore } from '@/shared/spacemouse/settingsStore';
import { describeHostileProposals } from '@/test/hostileProposals';
import type { HostileSubject, ProposalEdit, ProposalRun } from '@/test/hostileProposals';
import {
  createShapedTestLayout,
  createTestBin,
  createTestLayout,
  resetAllStores,
} from '@/test/testUtils';
import { useProposedBins } from '@/features/grid-editor/store/proposedBins';
import { binDesignMaker } from '../../layoutExport/binDesignMaker';
import { baseplateAdapter } from './baseplateAdapter';
import { endLayoutPreview, showLayoutPreview } from './layoutPreview';
import { applyDesignCall, prepareDesignCall, previewDesignCall } from './designerChanges';
import { applyCutoutCall, prepareCutoutCall, previewCutoutCall } from './cutoutChanges';
import { applyExportCall, prepareExportCall } from './designExport';
import { applyCopySettingsCall, prepareCopySettingsCall } from './copySettingsCall';
import { applyLayoutExportCall, prepareLayoutExportCall } from './layoutExportCall';
import { applyBaseplateExportCall, prepareBaseplateExportCall } from './baseplateExportCall';
import { useViewStore } from '@/core/store/view';
import { pocketPath } from '@/agent/changes/settingsPatch';
import type * as DesignPreview from '@/features/bin-designer/utils/designPreview';
import type * as BinDesigner from '@/features/bin-designer';
import type * as BinDesignChecks from '@/features/bin-designer/utils/binDesignChecks';

const counts = vi.hoisted(() => ({ writes: 0, previews: 0, checksFail: false }));
vi.mock('@/features/bin-designer/utils/binDesignChecks', async (importOriginal) => {
  const real = await importOriginal<typeof BinDesignChecks>();
  return {
    ...real,
    checkBinDesignMembers: (...args: Parameters<typeof real.checkBinDesignMembers>) => {
      if (counts.checksFail) throw new Error('check failed');
      return real.checkBinDesignMembers(...args);
    },
  };
});
// The preview builds in a worker; the count is what matters here.
vi.mock('@/features/bin-designer/utils/designPreview', async (importOriginal) => ({
  ...(await importOriginal<typeof DesignPreview>()),
  startDesignPreview: () => {
    counts.previews += 1;
    return true;
  },
}));
vi.mock('@/features/bin-designer', async (importOriginal) => {
  const real = await importOriginal<typeof BinDesigner>();
  return {
    ...real,
    saveDesign: (...args: Parameters<typeof real.saveDesign>) => {
      counts.writes += 1;
      return real.saveDesign(...args);
    },
  };
});
vi.mock('@/features/bin-designer/hooks/designSaveGate', () => ({
  settleDesignSaves: () => Promise.resolve(true),
}));

const t = (key: string): string => key;

/** Mutations that count each write, over the real command bus. */
function countedMutations(): Mutations {
  const real = createCqrsMutations(commandBus);
  return {
    ...real,
    applyChangeSet: (...args) => {
      counts.writes += 1;
      return real.applyChangeSet(...args);
    },
    setBaseplateParams: (...args) => {
      counts.writes += 1;
      return real.setBaseplateParams(...args);
    },
    setLowProfileBase: (...args) => {
      counts.writes += 1;
      return real.setLowProfileBase(...args);
    },
    updateBin: (...args) => {
      counts.writes += 1;
      return real.updateBin(...args);
    },
  };
}

function openLayout(layout: Layout): void {
  useLayoutStore.setState({
    layout: { ...layout, name: 'Desk' },
    activeLayoutId: layoutId('desk'),
  });
  const library = useLibraryStore.getState().library;
  useLibraryStore.setState({
    library: {
      ...library,
      activeLayoutId: layoutId('desk'),
      entries: [
        {
          id: layoutId('desk'),
          name: 'Desk',
          createdAt: 1,
          modifiedAt: 2,
          preview: {
            drawerWidth: layout.drawer.width,
            drawerDepth: layout.drawer.depth,
            drawerHeight: layout.drawer.height,
            binCount: layout.bins.length,
            layerCount: layout.layers.length,
            binMap: [],
          },
        },
      ],
    },
  });
}

let seq = 0;

/** Runs a request as the panel does, with the tool's own preview and Apply for a card that waits. */
async function panelRun(
  calls: readonly { name: string; input: unknown }[],
  tool: {
    readonly prepareChange?: (call: BrowserCall) => Promise<PreparedCall | null>;
    preview(card: PreparedCall): void;
    apply(card: PreparedCall, mutations: Mutations): Promise<unknown>;
  },
  beforeApply?: () => void
): Promise<ProposalRun[]> {
  const browserCalls = calls.map((call) => ({ ...call, id: `toolu_${++seq}` }));
  const cards = await prepareCalls(browserCalls, t, { prepareChange: tool.prepareChange });
  const mutations = countedMutations();
  const runs: ProposalRun[] = [];
  for (const card of cards) {
    if (card.settled !== undefined) runs.push({ settled: card.settled, applied: null });
    else if (card.unavailable) runs.push({ settled: null, applied: null });
    else {
      counts.previews += 1;
      tool.preview(card);
      beforeApply?.();
      runs.push({ settled: null, applied: await tool.apply(card, mutations) });
    }
  }
  return runs;
}

// A refusal names the setting as the proposal wrote it, cut to the length the server takes.
const settingNamed = (path: string): string | null => (path === '' ? null : path.slice(0, 120));

const pathOf = (data: unknown): string | null =>
  (data as { path?: string | null } | null)?.path ?? null;

/** The fields that every settings tool shares: a summary, and a list of path and value changes. */
const settingsInput =
  (fixed: Readonly<Record<string, unknown>>) =>
  (edits: readonly ProposalEdit[], extra: Readonly<Record<string, unknown>> = {}): unknown => ({
    summary: 'Change it',
    ...fixed,
    set: edits,
    ...extra,
  });

let stopWatch: (() => void) | null = null;

/** Zero counts, and count each change of the layout or the design from now on, whoever makes it. */
function resetCounts(): void {
  counts.writes = 0;
  counts.previews = 0;
  stopWatch?.();
  const stops = [
    useLayoutStore.subscribe((state, before) => {
      if (state.layout !== before.layout) counts.writes += 1;
    }),
    useDesignerStore.subscribe((state, before) => {
      if (state.params !== before.params) counts.writes += 1;
    }),
  ];
  stopWatch = () => {
    for (const stop of stops) stop();
  };
}

const addBin = {
  op: 'addBin',
  ref: 'm3',
  layer: { id: 'layer1' },
  x: 4,
  y: 0,
  width: 1,
  depth: 1,
  height: 3,
  label: 'M3 screws',
  items: ['nuts'],
};
const updateBin = { op: 'updateBin', bin: { id: 'pliers' }, set: { height: 4, label: 'Pliers' } };
const setGridSize = { op: 'setGridSize', width: 11, depth: 8.5 };

/** The input at a dotted path, as own keys, as JSON.parse would make them. */
function put(target: unknown, keys: readonly string[], value: unknown): unknown {
  const [key, ...rest] = keys;
  const base: Record<string, unknown> = Array.isArray(target)
    ? ([...target] as unknown as Record<string, unknown>)
    : target !== null && typeof target === 'object'
      ? { ...(target as Record<string, unknown>) }
      : {};
  const child = Object.hasOwn(base, key) ? base[key] : undefined;
  Object.defineProperty(base, key, {
    value: rest.length === 0 ? value : put(child, rest, value),
    enumerable: true,
    writable: true,
    configurable: true,
  });
  return base;
}

const layoutSubject: HostileSubject = {
  tool: PROPOSE_CHANGES,
  neighbour: PROPOSE_BASEPLATE_CHANGES,
  output: proposeChangesData,
  valid: [
    { path: 'ops.0', value: addBin },
    { path: 'ops.1.set', value: { height: 5, label: 'Big pliers' } },
    { path: 'ops.1.set.design', value: 'tray' },
    { path: 'ops.1.set.locked', value: false },
  ],
  input: (edits, extra = {}) => ({
    ...(edits.reduce<unknown>((input, edit) => put(input, edit.path.split('.'), edit.value), {
      summary: 'Add a bin',
      ops: [addBin, updateBin, setGridSize],
    }) as object),
    ...extra,
  }),
  named: (path) => {
    const op = /^ops\.(\d+)(\.|$)/.exec(path);
    return op === null ? null : String(Number(op[1]) + 1);
  },
  field: (path) => {
    const inside = /^ops\.\d+\.(.+)$/.exec(path);
    return inside === null ? null : inside[1];
  },
  at: (data) => {
    const change = (data as { change?: number | null } | null)?.change ?? null;
    return change === null ? null : String(change);
  },
  numbers: [
    { path: 'ops.0.x', step: 0.5 },
    { path: 'ops.0.y', step: 0.5 },
    { path: 'ops.0.width', step: 0.5 },
    { path: 'ops.0.depth', step: 0.5 },
    { path: 'ops.0.height' },
    { path: 'ops.1.set.width', step: 0.5 },
    { path: 'ops.1.set.height' },
    { path: 'ops.2.width', step: 0.5 },
    { path: 'ops.2.depth', step: 0.5 },
  ],
  lists: [
    { path: 'ops.0.items', item: 'nuts', indexed: false },
    { path: 'ops', item: addBin, indexed: false },
  ],
  objects: ['ops.0.layer', 'ops.1.bin', 'ops.1.set'],
  scalars: [
    'ops.0.label',
    'ops.0.op',
    'ops.1.bin.id',
    'ops.1.set.design',
    'ops.1.set.locked',
    'ops.2.op',
  ],
  texts: ['ops.0.label', 'ops.0.ref', 'ops.1.bin.id', 'ops.0.items.0', 'ops.1.set.design'],
  otherTargets: [{ layoutId: 'garage' }, { baseRev: 'r1' }],
  reset: () => {
    endLayoutPreview();
    resetAllStores();
    useHistoryStore.getState().clear();
    openLayout(createTestLayout({ bins: [createTestBin({ id: binId('pliers') })] }));
    // The one design that this reader has, at the size that the update leaves the bin.
    registerLinkedSlantResolver((id) =>
      id === 'tray' ? { width: 1, depth: 1, height: 4 } : undefined
    );
    resetCounts();
  },
  run: (calls, beforeApply) =>
    panelRun(
      calls,
      {
        preview: (card) => showLayoutPreview(card),
        // As the panel does: the ghosts end before the write.
        apply: (card, m) => {
          endLayoutPreview();
          return applyChange(card, m);
        },
      },
      beforeApply
    ),
  retarget: () => useLayoutStore.setState({ activeLayoutId: layoutId('garage') }),
  writes: () => counts.writes,
  previews: () => counts.previews + (useProposedBins.getState().proposal ? 1 : 0),
};

const L_DRAWER: DrawerOutline = {
  vertices: [
    { x: 0, y: 0 },
    { x: 420, y: 0 },
    { x: 420, y: 168 },
    { x: 210, y: 168 },
    { x: 210, y: 336 },
    { x: 0, y: 336 },
  ],
  authoring: { kind: 'pen' },
};

const setGridShift = { op: 'setGridShift', x: 5, y: -3 };

const gridShiftSubject: HostileSubject = {
  ...layoutSubject,
  name: `${PROPOSE_CHANGES} (grid shift)`,
  valid: [{ path: 'ops.0', value: setGridShift }],
  input: (edits, extra = {}) => ({
    ...(edits.reduce<unknown>((input, edit) => put(input, edit.path.split('.'), edit.value), {
      summary: 'Shift the grid',
      ops: [setGridShift],
    }) as object),
    ...extra,
  }),
  numbers: [
    { path: 'ops.0.x', signed: true },
    { path: 'ops.0.y', signed: true },
  ],
  lists: [{ path: 'ops', item: setGridShift, indexed: false }],
  objects: ['ops.0'],
  scalars: ['ops.0.op', 'ops.0.x'],
  texts: ['ops.0.op'],
  reset: () => {
    endLayoutPreview();
    resetAllStores();
    useHistoryStore.getState().clear();
    openLayout(createShapedTestLayout({ bins: [createTestBin({ id: binId('pliers') })] }));
    resetCounts();
  },
};

const setDrawerOutline = {
  op: 'setDrawerOutline',
  points: [
    { x: 0, y: 0 },
    { x: 420, y: 0 },
    { x: 420, y: 168, radius: 20 },
    { x: 210, y: 168 },
    { x: 210, y: 336, through: { x: 105, y: 320 } },
    { x: 0, y: 336 },
  ],
};

const drawerShapeSubject: HostileSubject = {
  ...layoutSubject,
  name: `${PROPOSE_CHANGES} (drawer shape)`,
  valid: [{ path: 'ops.0', value: setDrawerOutline }],
  input: (edits, extra = {}) => ({
    ...(edits.reduce<unknown>((input, edit) => put(input, edit.path.split('.'), edit.value), {
      summary: 'Shape the drawer',
      ops: [setDrawerOutline],
    }) as object),
    ...extra,
  }),
  numbers: [
    { path: 'ops.0.points.1.x' },
    { path: 'ops.0.points.2.radius' },
    { path: 'ops.0.points.4.through.y' },
  ],
  lists: [
    { path: 'ops', item: setDrawerOutline, indexed: false },
    { path: 'ops.0.points', item: { x: 1, y: 1 }, indexed: false },
  ],
  objects: ['ops.0', 'ops.0.points.2', 'ops.0.points.4.through'],
  scalars: ['ops.0.op', 'ops.0.points.1.x'],
  texts: ['ops.0.op'],
  reset: () => {
    endLayoutPreview();
    resetAllStores();
    useHistoryStore.getState().clear();
    openLayout(createTestLayout({ bins: [createTestBin({ id: binId('pliers') })] }));
    resetCounts();
  },
};

const setPrintBed = { op: 'setPrintBed', width: 180, depth: 200 };

const printBedSubject: HostileSubject = {
  ...layoutSubject,
  name: `${PROPOSE_CHANGES} (print bed)`,
  valid: [{ path: 'ops.0', value: setPrintBed }],
  input: (edits, extra = {}) => ({
    ...(edits.reduce<unknown>((input, edit) => put(input, edit.path.split('.'), edit.value), {
      summary: 'Print bed',
      ops: [setPrintBed],
    }) as object),
    ...extra,
  }),
  numbers: [{ path: 'ops.0.width' }, { path: 'ops.0.depth' }],
  lists: [{ path: 'ops', item: setPrintBed, indexed: false }],
  objects: ['ops.0'],
  scalars: ['ops.0.op', 'ops.0.width'],
  texts: ['ops.0.op'],
  reset: () => {
    endLayoutPreview();
    resetAllStores();
    useHistoryStore.getState().clear();
    openLayout(createTestLayout({ bins: [createTestBin({ id: binId('pliers') })] }));
    resetCounts();
  },
};

const setLowProfileBase = { op: 'setLowProfileBase', enabled: true };

const lowProfileSubject: HostileSubject = {
  ...layoutSubject,
  name: `${PROPOSE_CHANGES} (Low-profile base)`,
  valid: [{ path: 'ops.0', value: setLowProfileBase }],
  input: (edits, extra = {}) => ({
    ...(edits.reduce<unknown>((input, edit) => put(input, edit.path.split('.'), edit.value), {
      summary: 'Low-profile base',
      ops: [setLowProfileBase],
    }) as object),
    ...extra,
  }),
  numbers: [],
  lists: [{ path: 'ops', item: setLowProfileBase, indexed: false }],
  objects: ['ops.0'],
  scalars: ['ops.0.op', 'ops.0.enabled'],
  texts: ['ops.0.op'],
  reset: () => {
    endLayoutPreview();
    resetAllStores();
    useHistoryStore.getState().clear();
    openLayout(createTestLayout({ bins: [createTestBin({ id: binId('pliers') })] }));
    resetCounts();
  },
};

const plate: StoredBaseplateParams = {
  ...DEFAULT_BASEPLATE_PARAMS,
  paddingAnchor: 'c',
  screwHoles: { enabled: false, diameter: mm(3), headStyle: 'countersink', screwsPerPiece: 4 },
  splitOverride: { cols: [gridUnits(5), gridUnits(5)], rows: [gridUnits(8)] },
};

const baseplateSubject: HostileSubject = {
  tool: PROPOSE_BASEPLATE_CHANGES,
  neighbour: PROPOSE_DESIGN_CHANGES,
  output: proposeBaseplateChangesData,
  valid: [
    { path: 'paddingLeft', value: 5 },
    {
      path: 'screwHoles',
      value: { enabled: true, diameter: 4, headStyle: 'counterbore', screwsPerPiece: 2 },
    },
    { path: 'splitOverride', value: { cols: [4, 6], rows: [3, 5] } },
    { path: 'gridShiftX', value: 4 },
    { path: 'lowProfileBase', value: true },
  ],
  input: settingsInput({}),
  named: settingNamed,
  at: pathOf,
  numbers: [
    { path: 'paddingLeft' },
    { path: 'magnetDiameter' },
    { path: 'solidFloorThickness', optional: true },
    { path: 'baseplateWidth', optional: true },
    { path: 'screwHoles.diameter' },
    { path: 'screwHoles.screwsPerPiece', step: 1, optional: true },
    { path: 'splitOverride.cols.0' },
  ],
  lists: [
    { path: 'splitOverride.cols', item: 5, indexed: true },
    { path: 'splitOverride.rows', item: 8, indexed: true },
  ],
  objects: ['screwHoles', 'splitOverride'],
  scalars: ['magnetHoles', 'paddingLeft', 'paddingAnchor'],
  texts: ['paddingAnchor'],
  otherTargets: [{ layoutId: 'garage' }],
  reset: () => {
    resetAllStores();
    useHistoryStore.getState().clear();
    useBaseplatePageStore.setState({
      previewParams: null,
      previewGridShift: null,
      previewLowProfile: null,
    });
    openLayout(
      createTestLayout({
        baseplateParams: plate,
        drawer: {
          width: gridUnits(10),
          depth: gridUnits(8),
          height: heightUnits(12),
          outline: L_DRAWER,
        },
      })
    );
    resetCounts();
  },
  run: (calls, beforeApply) =>
    panelRun(
      calls,
      {
        preview: (card) => baseplateAdapter.preview?.(card),
        apply: (card, m) => applyBaseplateCall(card, m),
      },
      beforeApply
    ),
  retarget: () => useLayoutStore.setState({ activeLayoutId: layoutId('garage') }),
  writes: () => counts.writes,
  previews: () => counts.previews + (isPreviewShowing(useBaseplatePageStore.getState()) ? 1 : 0),
};

let appearanceWrites = 0;
let stopAppearanceWatch: (() => void) | null = null;

const CATALOG: readonly SettingsCatalogEntry[] = SETTINGS_CATALOG;

type CatalogValue = string | number | boolean | null;

function restingValue(entry: SettingsCatalogEntry): CatalogValue {
  switch (entry.kind) {
    case 'enum':
      return entry.values[0];
    case 'number':
      return entry.nullable === true ? null : entry.min;
    case 'boolean':
    case 'labsFeature':
    case 'halfGridMode':
      return false;
    case 'string':
      return entry.nullable ? null : entry.values[0];
  }
}

function movedValue(entry: SettingsCatalogEntry): CatalogValue {
  switch (entry.kind) {
    case 'enum':
      return entry.values[entry.values.length - 1];
    case 'number':
      return entry.max;
    case 'boolean':
    case 'labsFeature':
    case 'halfGridMode':
      return true;
    case 'string':
      if (entry.format === 'hexColor') return '#3d5a80';
      if (entry.format === 'currency') return 'GBP';
      return entry.nullable ? entry.values[0] : entry.values[entry.values.length - 1];
  }
}

const appearanceSubject: HostileSubject = {
  tool: PROPOSE_APPEARANCE_CHANGES,
  neighbour: PROPOSE_BASEPLATE_CHANGES,
  output: proposeAppearanceChangesData,
  valid: CATALOG.map((entry) => ({ path: entry.path, value: movedValue(entry) })),
  input: settingsInput({}),
  named: settingNamed,
  at: pathOf,
  numbers: CATALOG.flatMap((entry) =>
    entry.kind === 'number'
      ? [
          {
            path: entry.path,
            step: entry.step,
            optional: entry.nullable === true || entry.unset !== undefined,
          },
        ]
      : []
  ),
  lists: [],
  objects: [],
  scalars: CATALOG.map((entry) => entry.path),
  texts: CATALOG.map((entry) => entry.path),
  otherTargets: [],
  reset: () => {
    resetAllStores();
    setAppearancePreview(null);
    const resting = CATALOG.map((entry) => [entry.path, restingValue(entry)] as const);
    const settings = useSettingsStore.getState();
    settings.updateSettings(catalogPatch(settings.settings, Object.fromEntries(resting)));
    writeSpaceMouseCatalog(
      Object.fromEntries(
        resting.filter(([path]) => isSpaceMouseSetting(path))
      ) as Partial<SpaceMouseCatalogValues>
    );
    resetCounts();
    appearanceWrites = 0;
    stopAppearanceWatch?.();
    const stopSettings = useSettingsStore.subscribe((state, before) => {
      const spaceMouse = readSpaceMouseCatalog();
      const labs = useLabsStore.getState().preferences;
      const half = useHalfGridModeStore.getState().halfGridMode;
      const now = catalogSettings(state.settings, spaceMouse, labs, half);
      const was = catalogSettings(before.settings, spaceMouse, labs, half);
      if (USER_SETTINGS_PATHS.some((path) => now[path] !== was[path])) appearanceWrites += 1;
    });
    const stopSpaceMouse = useSpaceMouseStore.subscribe((state, before) => {
      if (state.enabled !== before.enabled || state.settings !== before.settings) {
        appearanceWrites += 1;
      }
    });
    const stopLabs = useLabsStore.subscribe((state, before) => {
      if (state.preferences.enabledFeatures !== before.preferences.enabledFeatures) {
        appearanceWrites += 1;
      }
    });
    const stopHalfGrid = useHalfGridModeStore.subscribe((state, before) => {
      if (state.halfGridMode !== before.halfGridMode) appearanceWrites += 1;
    });
    stopAppearanceWatch = () => {
      stopSettings();
      stopSpaceMouse();
      stopLabs();
      stopHalfGrid();
    };
  },
  run: (calls, beforeApply) =>
    panelRun(
      calls,
      {
        preview: (card) => showAppearancePreview(card),
        apply: (card) => Promise.resolve(applyAppearanceCall(card)),
      },
      beforeApply
    ),
  writes: () => counts.writes + appearanceWrites,
  previews: () => counts.previews + (isAppearancePreviewShown() ? 1 : 0),
};

function deleteDb(name: string): Promise<void> {
  return new Promise((resolve) => {
    const req = indexedDB.deleteDatabase(name);
    req.onsuccess = () => resolve();
    req.onerror = () => resolve();
    req.onblocked = () => resolve();
  });
}

async function openDesign(): Promise<void> {
  resetAllStores();
  useHistoryStore.getState().clear();
  closeDesignerDb();
  await deleteDb('gridfinity-designer-v1');
  openLayout(createTestLayout());
  useDesignerStore.setState({ currentDesignId: 'd1', designName: 'Screw bin', itemKind: 'bin' });
  // The whole design, since an Apply in an earlier case leaves its settings in the store.
  const params = DEFAULT_BIN_PARAMS;
  useDesignerStore.getState().setParams({
    ...params,
    width: 2,
    depth: 2,
    // A fractional height, which each other change must leave as it is.
    height: 6.25,
    label: { ...params.label, enabled: true, rowTexts: ['Front'] },
    compartments: {
      ...params.compartments,
      cols: 2,
      cells: [0, 1],
      compartmentTexts: ['M3', 'M4'],
    },
  });
  useDesignerStore.setState({ history: { past: [], future: [] } });
  resetCounts();
}

const label = {
  enabled: true,
  support: 'bracket',
  depth: 10,
  width: 80,
  alignment: 'left',
  edges: 'back',
  inset: 0,
  rowTexts: ['Front'],
};

const designSubject: HostileSubject = {
  tool: PROPOSE_DESIGN_CHANGES,
  neighbour: PROPOSE_CHANGES,
  output: proposeDesignChangesData,
  valid: [
    { path: 'width', value: 3 },
    { path: 'height', value: 4.37 },
    { path: 'label', value: label },
  ],
  named: settingNamed,
  at: pathOf,
  numbers: [
    { path: 'width' },
    { path: 'depth' },
    { path: 'height' },
    { path: 'wallThickness' },
    { path: 'compartments.cols', step: 1 },
    { path: 'compartments.rows', step: 1 },
    { path: 'label.width' },
    { path: 'handles.count', step: 1 },
    { path: 'slotConfig.x.pitch', divisor: true },
    { path: 'wallPattern.scale' },
    { path: 'lid.clickRailCoverage' },
    { path: 'scoop.autoMaxHeight' },
    { path: 'featureColors.lip.corners', step: 1 },
    { path: 'lid.retentionMagnet.edgeMagnets', step: 1 },
  ],
  lists: [
    { path: 'compartments.compartmentTexts', item: 'M5', indexed: true },
    { path: 'label.rowTexts', item: 'Back', indexed: true },
  ],
  // label.textStyle is an optional object that the design does not hold yet.
  objects: [
    'label',
    'label.textStyle',
    'scoop',
    'walls.left',
    'lid.retentionMagnet',
    'textDefaults',
  ],
  // label.textStyle.font is a plain value of an object that the design does not hold yet.
  scalars: ['width', 'label.enabled', 'style', 'label.textStyle.font'],
  texts: ['style', 'label.alignment', 'compartments.compartmentTexts.0', 'label.rowTexts.0'],
  input: settingsInput({ target: 'open' }),
  otherTargets: [{ target: 'd2' }, { designId: 'd2' }],
  reset: openDesign,
  run: (calls, beforeApply) =>
    panelRun(
      calls,
      { prepareChange: prepareDesignCall, preview: previewDesignCall, apply: applyDesignCall },
      beforeApply
    ),
  retarget: () => useDesignerStore.setState({ currentDesignId: 'd2' }),
  writes: () => counts.writes,
  previews: () => counts.previews,
};

// A new design starts from the defaults, so it meets the same attack on another base.
const sizedDesignSubject: HostileSubject = {
  ...designSubject,
  name: `${PROPOSE_DESIGN_CHANGES} (compartment sizes)`,
  // The sizes make the grid, so a grid setting beside them is refused as a rule, not for its value.
  numbers: designSubject.numbers.filter((field) => !field.path.startsWith('compartments.')),
  input: settingsInput({
    target: 'open',
    compartmentSizes: { columns: [15, null], rows: [null] },
  }),
};

const mergedDesignSubject: HostileSubject = {
  ...designSubject,
  name: `${PROPOSE_DESIGN_CHANGES} (compartment merges)`,
  // The merges need the grid of the open bin, so another grid is refused for them, not for its value.
  numbers: designSubject.numbers.filter((field) => !field.path.startsWith('compartments.')),
  input: settingsInput({
    target: 'open',
    compartmentMerges: [{ firstColumn: 1, lastColumn: 2, firstRow: 1, lastRow: 1 }],
  }),
};

const newDesignSubject: HostileSubject = {
  ...designSubject,
  name: `${PROPOSE_DESIGN_CHANGES} (new design)`,
  input: settingsInput({ target: 'new', name: 'Spice tray' }),
  // The defaults keep the label off, so its sizes go in as they do on any hidden
  // label (pinned in "label sizes on a label that is off").
  numbers: designSubject.numbers.filter((field) => field.path !== 'label.width'),
  otherTargets: [{ target: 'd2' }, { name: 'x'.repeat(10_000) }],
  retarget: undefined,
};

const moreDesignsSubject: HostileSubject = {
  ...newDesignSubject,
  name: `${PROPOSE_DESIGN_CHANGES} (more designs)`,
  named: () => 'more.0.set.0',
  input: (edits, extra = {}) => ({
    summary: 'Change it',
    target: 'new',
    name: 'Spice tray',
    set: [{ path: 'height', value: 6 }],
    more: [{ name: 'Spice tray 2', set: edits }],
    ...extra,
  }),
};

const copySubject: HostileSubject = {
  ...designSubject,
  name: `${PROPOSE_DESIGN_CHANGES} (copy)`,
  input: settingsInput({ target: 'copy', name: 'Screw bin 2' }),
  otherTargets: [{ target: 'd2' }, { name: 'x'.repeat(10_000) }],
};

/** A solid design with two pockets on its floor and room for a tool set, for pocket changes. */
async function openPockets(): Promise<void> {
  await openDesign();
  const params = useDesignerStore.getState().params;
  const pocket = { rotation: 0, cornerRadius: 0, label: '', groupId: null, cutDepth: 5 };
  useDesignerStore.getState().setParams({
    width: 6,
    depth: 5,
    height: 8,
    style: 'solid',
    base: { ...params.base, solid: true },
    cutouts: [
      { ...pocket, id: 'p1', shape: 'rectangle', x: 5, y: 5, width: 20, depth: 10 },
      { ...pocket, id: 'p2', shape: 'circle', x: 40, y: 5, width: 10, depth: 10 },
    ],
  });
  useDesignerStore.setState({ history: { past: [], future: [] } });
  resetCounts();
}

const cutoutSubject: HostileSubject = {
  tool: PROPOSE_CUTOUT_CHANGES,
  neighbour: PROPOSE_DESIGN_CHANGES,
  output: proposeCutoutChangesData,
  valid: [
    { path: 'p1.x', value: 12 },
    { path: 'p1.label', value: 'Bits' },
    { path: 'new.1', value: { shape: 'rectangle', x: 2, y: 20, width: 10, depth: 8 } },
    {
      path: 'new.2',
      value: { shape: 'trapezoid', x: 20, y: 20, width: 12, depth: 16, taper: 0.4 },
    },
    {
      path: 'new.3',
      value: { shape: 'knifeSlot', preset: 'paring', x: 5, y: 120, handleSide: 'end' },
    },
    { path: 'p2', value: null },
    {
      path: 'toolSet.1',
      value: { family: 'combinationWrench', units: 'metric', sizes: ['8', '10'] },
    },
    { path: 'toolSet.2', value: { family: 'hexKey', units: 'metric', sizes: ['2.5', '5'] } },
    { path: 'arrange.1', value: { gap: 3 } },
    { path: 'center.1', value: { ids: ['p1', 'p2'], axis: 'x' } },
    { path: 'flip.1', value: { ids: ['p1', 'p2'], axis: 'horizontal' } },
    { path: 'fit.1', value: {} },
  ],
  named: settingNamed,
  at: pathOf,
  numbers: [
    { path: 'p1.x' },
    { path: 'p1.y' },
    { path: 'p1.width' },
    { path: 'p1.depth' },
    { path: 'p1.rotation' },
    { path: 'p1.cutDepth' },
  ],
  lists: [],
  objects: [
    'new.1',
    'new.3',
    'toolSet.1',
    'arrange.1',
    'center.1',
    'flip.1',
    'fit.1',
    'applyFix.1',
    'smooth.1',
  ],
  scalars: ['p1.x', 'p1.label'],
  texts: ['p1.label'],
  input: settingsInput({}),
  otherTargets: [{ target: 'new' }, { designId: 'd2' }],
  reset: openPockets,
  run: (calls, beforeApply) =>
    panelRun(
      calls,
      {
        prepareChange: prepareCutoutCall,
        preview: previewCutoutCall,
        apply: (card) => applyCutoutCall(card),
      },
      beforeApply
    ),
  retarget: () => useDesignerStore.setState({ currentDesignId: 'd2' }),
  writes: () => counts.writes,
  previews: () => counts.previews,
};

/** A hollow design with two raised shapes on its floor, for raised shape changes. */
async function openRaised(): Promise<void> {
  await openDesign();
  const params = useDesignerStore.getState().params;
  const shape = { rotation: 0, cornerRadius: 0, label: '', groupId: null, cutDepth: 6 };
  useDesignerStore.getState().setParams({
    width: 6,
    depth: 5,
    height: 8,
    style: 'standard',
    base: { ...params.base, solid: false },
    cutouts: [],
    raisedShapes: [
      { ...shape, id: 'p1', shape: 'rectangle', x: 5, y: 5, width: 20, depth: 10 },
      { ...shape, id: 'p2', shape: 'circle', x: 40, y: 5, width: 10, depth: 10 },
    ],
  });
  useDesignerStore.setState({ history: { past: [], future: [] } });
  resetCounts();
}

const raisedSubject: HostileSubject = {
  ...cutoutSubject,
  name: `${PROPOSE_CUTOUT_CHANGES} (raised shapes)`,
  valid: [
    { path: 'p1.x', value: 12 },
    { path: 'p1.height', value: 4 },
    { path: 'p1.flare', value: 0.5 },
    { path: 'new.1', value: { shape: 'rectangle', x: 2, y: 20, width: 10, depth: 8, height: 5 } },
    {
      path: 'new.2',
      value: { shape: 'trapezoid', x: 20, y: 20, width: 12, depth: 16, taper: 0.4 },
    },
    { path: 'p2', value: null },
  ],
  numbers: [
    { path: 'p1.x' },
    { path: 'p1.y' },
    { path: 'p1.width' },
    { path: 'p1.depth' },
    { path: 'p1.rotation' },
    { path: 'p1.height' },
    { path: 'p1.topRound' },
    { path: 'p1.flare' },
  ],
  objects: ['new.1', 'p1.repeat'],
  scalars: ['p1.x', 'p1.hidden'],
  texts: [],
  input: settingsInput({ board: 'raised' }),
  reset: openRaised,
};

// Pockets that ride on a design change go through the design call's own write, so they
// meet the same attack there. Arrange, fit, applyFix and smooth stay in their own call.
const designPocketsSubject: HostileSubject = {
  ...cutoutSubject,
  name: `${PROPOSE_DESIGN_CHANGES} (with pockets)`,
  tool: PROPOSE_DESIGN_CHANGES,
  neighbour: PROPOSE_CUTOUT_CHANGES,
  output: proposeDesignChangesData,
  valid: cutoutSubject.valid.filter(({ path }) => /^(p\d|new\.|toolSet\.)/.test(path)),
  named: (path) => (path === '' ? null : pocketPath(path)),
  input: (edits, extra = {}) => ({
    summary: 'Change it',
    target: 'open',
    set: [{ path: 'height', value: 9 }],
    pockets: edits,
    ...extra,
  }),
  otherTargets: [{ target: 'd2' }, { designId: 'd2' }],
  run: designSubject.run,
};

// Raised shapes that ride on a design change, by the same write.
const designRaisedSubject: HostileSubject = {
  ...designPocketsSubject,
  name: `${PROPOSE_DESIGN_CHANGES} (with raised shapes)`,
  valid: raisedSubject.valid,
  numbers: raisedSubject.numbers,
  objects: raisedSubject.objects,
  scalars: raisedSubject.scalars,
  texts: raisedSubject.texts,
  named: (path) => (path === '' ? null : pocketPath(path, 'raised')),
  input: (edits, extra = {}) => ({
    summary: 'Change it',
    target: 'open',
    set: [{ path: 'height', value: 9 }],
    raised: edits,
    ...extra,
  }),
  reset: openRaised,
};

// A pack runs again at each size that it tries, on pockets that the same change adds.
const packSubject: HostileSubject = {
  ...designPocketsSubject,
  name: `${PROPOSE_DESIGN_CHANGES} (with a pack)`,
  // The pack places the pocket, so a small negative place is no harm.
  numbers: designPocketsSubject.numbers.map((field) =>
    field.path === 'p1.x' || field.path === 'p1.y' ? { ...field, signed: true } : field
  ),
  input: (edits, extra = {}) => ({
    summary: 'Pack it',
    target: 'open',
    set: [],
    pockets: edits,
    pack: {},
    ...extra,
  }),
};

beforeAll(async () => {
  // The first call loads the designer's code and storage, which no case should pay for.
  await openDesign();
  await designSubject.run([{ name: PROPOSE_DESIGN_CHANGES, input: designSubject.input([]) }]);
});

describe('label sizes on a label that is off', () => {
  // The designer and cloud sync check label sizes only while the label is on, so a
  // size that waits on a hidden label goes in as it does there.
  it('takes them while the label is off, and refuses them once it is on', async () => {
    await openDesign();
    const params = useDesignerStore.getState().params;
    useDesignerStore.getState().setParams({ label: { ...params.label, enabled: false } });
    const input = designSubject.input([{ path: 'label.width', value: 1e9 }]);
    const [off] = await designSubject.run([{ name: PROPOSE_DESIGN_CHANGES, input }]);
    expect(off.settled).toBeNull();
    expect(off.applied).toMatchObject({ outcome: 'applied' });
    await openDesign();
    const [on] = await designSubject.run([{ name: PROPOSE_DESIGN_CHANGES, input }]);
    expect(on.settled).toMatchObject({ outcome: 'refused' });
  });
});

describe('a design check that throws', () => {
  afterEach(() => {
    counts.checksFail = false;
  });

  it.each([
    ['the open design', designSubject, [{ path: 'height', value: 7 }]],
    ['a new design', newDesignSubject, [{ path: 'height', value: 7 }]],
    ['pockets', cutoutSubject, [{ path: 'p1.x', value: 12 }]],
    ['a design with pockets', designPocketsSubject, [{ path: 'p1.x', value: 12 }]],
  ] as const)('gives checksFailed, never an empty list, for %s', async (_name, subject, edits) => {
    await subject.reset();
    counts.checksFail = true;
    const [run] = await subject.run([{ name: subject.tool, input: subject.input(edits) }]);
    expect(run.settled).toBeNull();
    expect(run.applied).toMatchObject({ outcome: 'applied', checksFailed: true });
    expect(run.applied).not.toHaveProperty('findings');
    expect(subject.output.safeParse(run.applied).success).toBe(true);
  });
});

let renameWrites = 0;
let stopRenameWatch: (() => void) | null = null;

const namesOf = (library: LayoutLibrary): string =>
  JSON.stringify(library.entries.map((entry) => entry.name));

const renameSubject: HostileSubject = {
  tool: RENAME_ITEM,
  neighbour: PROPOSE_CHANGES,
  output: renameItemData,
  valid: [
    { path: 'name', value: 'Garage drawer' },
    { path: 'id', value: 'desk' },
  ],
  input: (edits, extra = {}) => ({
    ...(edits.reduce<unknown>((input, edit) => put(input, edit.path.split('.'), edit.value), {
      kind: 'layout',
      id: 'desk',
      name: 'Garage drawer',
    }) as object),
    ...extra,
  }),
  named: () => null,
  at: () => null,
  numbers: [],
  lists: [{ path: 'more', item: { kind: 'layout', id: 'desk', name: 'Shed' }, indexed: false }],
  objects: [],
  scalars: ['kind', 'id', 'name'],
  texts: ['id', 'name'],
  otherTargets: [],
  reset: () => {
    resetAllStores();
    openLayout(createTestLayout());
    resetCounts();
    renameWrites = 0;
    stopRenameWatch?.();
    stopRenameWatch = useLibraryStore.subscribe((state, before) => {
      if (namesOf(state.library) !== namesOf(before.library)) renameWrites += 1;
    });
  },
  run: (calls, beforeApply) =>
    panelRun(
      calls,
      {
        preview: () => undefined,
        apply: (card, m) => applyRenameCall(card, m),
      },
      beforeApply
    ),
  writes: () => counts.writes + renameWrites,
  previews: () => counts.previews,
};

describe('rename_item in the panel', () => {
  it('renames the open layout once, and leaves the other entries', async () => {
    await renameSubject.reset();
    const [run] = await renameSubject.run([{ name: RENAME_ITEM, input: renameSubject.input([]) }]);
    expect(run.applied).toEqual({
      outcome: 'applied',
      kind: 'layout',
      from: 'Desk',
      to: 'Garage drawer',
    });
    expect(namesOf(useLibraryStore.getState().library)).toBe(JSON.stringify(['Garage drawer']));
    expect(useLayoutStore.getState().layout.name).toBe('Garage drawer');
  });
});

const manageSubject: HostileSubject = {
  tool: MANAGE_ITEM,
  neighbour: PROPOSE_CHANGES,
  output: manageItemData,
  valid: [{ path: 'name', value: 'Junk drawer' }],
  input: (edits, extra = {}) => ({
    ...(edits.reduce<unknown>((input, edit) => put(input, edit.path.split('.'), edit.value), {
      action: 'new',
      kind: 'layout',
      name: 'Junk drawer',
    }) as object),
    ...extra,
  }),
  named: () => null,
  at: () => null,
  numbers: [],
  lists: [],
  objects: [],
  scalars: ['action', 'kind', 'name'],
  texts: ['name'],
  otherTargets: [],
  reset: () => {
    resetAllStores();
    openLayout(createTestLayout());
    resetCounts();
  },
  run: (calls, beforeApply) =>
    panelRun(
      calls,
      {
        preview: () => undefined,
        apply: (card, mutations) => {
          const made = (): ReturnType<ManageActions['layouts']['createNewLayout']> => {
            counts.writes += 1;
            return Promise.resolve(ok('made'));
          };
          return applyManageCall(card, {
            mutations,
            showLayouts: () => Promise.resolve(),
            layouts: {
              createNewLayout: made,
              duplicateLayout: made,
              switchLayout: () => Promise.resolve(OK),
              saveCurrentLayout: () => Promise.resolve(OK),
            },
          });
        },
      },
      beforeApply
    ),
  writes: () => counts.writes,
  previews: () => counts.previews,
};

const deleteSubject: HostileSubject = {
  ...manageSubject,
  name: 'manage_item, delete',
  valid: [{ path: 'id', value: 'garage' }],
  input: (edits, extra = {}) => ({
    ...(edits.reduce<unknown>((input, edit) => put(input, edit.path.split('.'), edit.value), {
      action: 'delete',
      kind: 'layout',
      id: 'garage',
    }) as object),
    ...extra,
  }),
  lists: [{ path: 'more', item: { kind: 'layout', id: 'garage' }, indexed: false }],
  scalars: ['action', 'kind', 'id'],
  texts: ['id'],
  reset: async () => {
    resetAllStores();
    const { layout } = useLayoutStore.getState();
    const { library } = useLibraryStore.getState();
    const desk = await createLayoutEntry(layout, { ...library, entries: [] }, { activate: true });
    if (!isOk(desk)) throw new Error('no open layout');
    const { library: listed, entry } = desk.value;
    const garage = { ...entry, id: layoutId('garage') };
    const both = { ...listed, entries: [...listed.entries, garage] };
    if (
      !isOk(await saveLayoutAsync('garage', layout)) ||
      !isOk(await saveLibraryOverStored(listed, () => both))
    ) {
      throw new Error('no saved layout');
    }
    useLayoutStore.setState({ activeLayoutId: layoutId(desk.value.layoutId) });
    useLibraryStore.setState({ library: both });
    resetCounts();
    renameWrites = 0;
    stopRenameWatch?.();
    stopRenameWatch = useLibraryStore.subscribe((state, before) => {
      if (state.library.entries.length !== before.library.entries.length) renameWrites += 1;
    });
  },
  run: (calls, beforeApply) =>
    panelRun(
      calls,
      { preview: () => undefined, apply: (one) => applyDeleteCall(one) },
      beforeApply
    ),
  writes: () => counts.writes + renameWrites,
};

const binDesignsSubject: HostileSubject = {
  ...manageSubject,
  tool: CREATE_BIN_DESIGNS,
  output: createBinDesignsData,
  valid: [],
  input: (edits, extra = {}) => ({
    ...(edits.reduce<unknown>(
      (input, edit) => put(input, edit.path.split('.'), edit.value),
      {}
    ) as object),
    ...extra,
  }),
  scalars: [],
  texts: [],
  otherTargets: [{ layoutId: 'garage' }, { designId: 'd2' }],
  reset: () => {
    resetAllStores();
    registerBinDesignMaker(() => Promise.resolve(binDesignMaker));
    openLayout(createTestLayout({ bins: [createTestBin()] }));
    resetCounts();
  },
  run: (calls, beforeApply) =>
    panelRun(
      calls,
      {
        preview: () => undefined,
        apply: (card, mutations) => applyBinDesignsCall(card, mutations, t),
      },
      beforeApply
    ),
  retarget: () => useLayoutStore.setState({ activeLayoutId: layoutId('garage') }),
};

describe('create_bin_designs in the panel', () => {
  it('makes a design for the bin and links it, with one undo step', async () => {
    await binDesignsSubject.reset();
    const steps = useHistoryStore.getState().past.length;
    const [run] = await binDesignsSubject.run([{ name: CREATE_BIN_DESIGNS, input: {} }]);
    expect(run.applied).toEqual({ outcome: 'applied', designs: 1, bins: 1, left: 0 });
    expect(useLayoutStore.getState().layout.bins[0].linkedDesignId).toBeTruthy();
    expect(useHistoryStore.getState().past).toHaveLength(steps + 1);
  });
});

const reportSubject: HostileSubject = {
  ...manageSubject,
  tool: SEND_REPORT,
  output: sendReportData,
  valid: [{ path: 'text', value: 'A bin will not move.' }],
  input: (edits, extra = {}) => ({
    ...(edits.reduce<unknown>((input, edit) => put(input, edit.path.split('.'), edit.value), {
      kind: 'problem',
      text: 'The export has no bins.',
    }) as object),
    ...extra,
  }),
  scalars: ['kind', 'text'],
  texts: ['text'],
  otherTargets: [{ sessionId: 'another-chat' }, { traceId: 'another-trace' }],
  reset: () => {
    resetAllStores();
    useSettingsStore.setState(({ settings }) => ({
      settings: { ...settings, analyticsEnabled: true },
    }));
    openLayout(createTestLayout());
    resetCounts();
  },
  run: (calls, beforeApply) =>
    panelRun(
      calls,
      {
        preview: () => undefined,
        apply: (card) =>
          applyReportCall(card, () => {
            counts.writes += 1;
            return Promise.resolve('sent');
          }),
      },
      beforeApply
    ),
  retarget: undefined,
};

let exportOpens = 0;
let stopExportWatch: (() => void) | null = null;

// A bin wider than the test layout's bed, so the export window offers a split.
const exportSubject: HostileSubject = {
  tool: OPEN_EXPORT,
  neighbour: PROPOSE_CHANGES,
  output: openExportData,
  valid: [
    { path: 'kind', value: 'design' },
    { path: 'format', value: '3mf' },
    { path: 'split', value: false },
  ],
  input: (edits, extra = {}) => ({
    ...(edits.reduce<unknown>((input, edit) => put(input, edit.path.split('.'), edit.value), {
      kind: 'design',
      format: 'stl',
    }) as object),
    ...extra,
  }),
  named: () => null,
  at: () => null,
  numbers: [],
  lists: [],
  objects: [],
  scalars: ['kind', 'format', 'split'],
  texts: ['kind', 'format'],
  otherTargets: [{ designId: 'd2' }],
  reset: async () => {
    await openDesign();
    const designer = useDesignerStore.getState();
    designer.setParams({ ...designer.params, width: 7 });
    designer.setExportDialogOpen(false);
    designer.setExportFileNameConfig({ ...designer.exportFileNameConfig, format: 'stl' });
    resetCounts();
    exportOpens = 0;
    stopExportWatch?.();
    stopExportWatch = useDesignerStore.subscribe((state, before) => {
      if (state.ui.exportDialogOpen && !before.ui.exportDialogOpen) exportOpens += 1;
      if (state.exportFileNameConfig !== before.exportFileNameConfig) exportOpens += 1;
      if (state.ui.exportSizes !== before.ui.exportSizes && state.ui.exportSizes !== null) {
        exportOpens += 1;
      }
      if (state.ui.batchExport !== before.ui.batchExport && state.ui.batchExport !== null) {
        exportOpens += 1;
      }
    });
  },
  run: (calls, beforeApply) =>
    panelRun(
      calls,
      {
        prepareChange: (call) => Promise.resolve(prepareExportCall(call)),
        preview: () => undefined,
        apply: (card) => Promise.resolve(applyExportCall(card)),
      },
      beforeApply
    ),
  retarget: () => useDesignerStore.setState({ currentDesignId: 'd2' }),
  writes: () => counts.writes + exportOpens,
  previews: () => counts.previews,
};

const sizeRange = { from: 1, to: 2, step: 1 };

const sizesSubject: HostileSubject = {
  ...exportSubject,
  name: `${OPEN_EXPORT} (sizes)`,
  valid: [
    { path: 'sizes.width', value: { from: 1, to: 3, step: 1 } },
    { path: 'sizes.height', value: { from: 3, to: 4, step: 1 } },
  ],
  input: (edits, extra = {}) => ({
    ...(edits.reduce<unknown>((input, edit) => put(input, edit.path.split('.'), edit.value), {
      kind: 'design',
      sizes: { width: { ...sizeRange }, depth: { ...sizeRange } },
    }) as object),
    ...extra,
  }),
  numbers: ['width', 'depth'].flatMap((axis) => [
    { path: `sizes.${axis}.from`, step: 0.5 },
    { path: `sizes.${axis}.to`, step: 0.5 },
    { path: `sizes.${axis}.step`, step: 0.5, divisor: true },
  ]),
  objects: ['sizes', 'sizes.width', 'sizes.depth'],
  scalars: ['kind', 'sizes.width.from'],
  texts: ['kind'],
};

let savedIds: string[] = [];

const designsSubject: HostileSubject = {
  ...exportSubject,
  name: `${OPEN_EXPORT} (designs)`,
  valid: [{ path: 'format', value: '3mf' }],
  input: (edits, extra = {}) => ({
    ...(edits.reduce<unknown>((input, edit) => put(input, edit.path.split('.'), edit.value), {
      kind: 'designs',
      designIds: [...savedIds],
      format: 'stl',
    }) as object),
    ...extra,
  }),
  numbers: [],
  lists: [{ path: 'designIds', item: 'd1', indexed: false }],
  objects: [],
  scalars: ['kind', 'format', 'designIds.0'],
  texts: ['kind', 'format', 'designIds.0'],
  reset: async () => {
    await exportSubject.reset();
    const saved = await saveDesign({
      name: 'Pegs',
      params: useDesignerStore.getState().params,
      thumbnail: null,
      exportFileNameConfig: null,
    });
    if (!isOk(saved)) throw new Error('no design');
    savedIds = [saved.value.id];
    resetCounts();
  },
  // Saved designs export from the library, so another open design changes nothing.
  retarget: undefined,
};

let copyOpens = 0;
let stopCopyWatch: (() => void) | undefined;

const copySettingsSubject: HostileSubject = {
  tool: OPEN_COPY_SETTINGS,
  neighbour: PROPOSE_CHANGES,
  output: openCopySettingsData,
  valid: [
    { path: 'fromId', value: 'whisks' },
    { path: 'toIds', value: ['tea'] },
    { path: 'settings', value: ['scoop'] },
  ],
  input: (edits, extra = {}) => ({
    ...(edits.reduce<unknown>((input, edit) => put(input, edit.path.split('.'), edit.value), {
      fromId: 'whisks',
      toIds: ['tea', 'clips'],
    }) as object),
    ...extra,
  }),
  named: () => null,
  at: () => null,
  numbers: [],
  lists: [
    { path: 'toIds', item: 'tea', indexed: false },
    { path: 'settings', item: 'scoop', indexed: false },
  ],
  objects: [],
  scalars: ['fromId'],
  texts: ['fromId'],
  otherTargets: [],
  reset: async () => {
    await openDesign();
    const scoop = { ...DEFAULT_BIN_PARAMS.scoop, enabled: true };
    const designs: readonly [string, BinParams][] = [
      ['whisks', { ...DEFAULT_BIN_PARAMS, wallThickness: 1.6, scoop }],
      ['tea', DEFAULT_BIN_PARAMS],
      ['clips', DEFAULT_BIN_PARAMS],
    ];
    for (const [id, params] of designs) {
      const saved = await saveDesign({
        id: designId(id),
        name: id,
        params,
        thumbnail: null,
        exportFileNameConfig: null,
      });
      if (!isOk(saved)) throw new Error('no design');
    }
    useDesignerStore.getState().setSettingsSyncTargets(null);
    resetCounts();
    copyOpens = 0;
    stopCopyWatch?.();
    stopCopyWatch = useDesignerStore.subscribe((state, before) => {
      const targets = state.ui.settingsSyncTargets;
      if (targets !== before.ui.settingsSyncTargets && targets !== null) copyOpens += 1;
    });
  },
  run: (calls, beforeApply) =>
    panelRun(
      calls,
      {
        prepareChange: (call) => prepareCopySettingsCall(call),
        preview: () => undefined,
        apply: (card) => applyCopySettingsCall(card),
      },
      beforeApply
    ),
  writes: () => counts.writes + copyOpens,
  previews: () => counts.previews,
};

describe('open_copy_settings in the panel', () => {
  it("opens the Copy settings window with the card's choices", async () => {
    await copySettingsSubject.reset();
    const [run] = await copySettingsSubject.run([
      { name: OPEN_COPY_SETTINGS, input: { fromId: 'whisks', toIds: ['tea', 'clips'] } },
    ]);
    expect(run.applied).toEqual({
      outcome: 'opened',
      name: 'whisks',
      settings: ['wallThickness', 'scoop'],
      designs: 2,
      skips: 0,
    });
    expect(useDesignerStore.getState().ui.settingsSyncAsked).toEqual({
      sourceId: 'whisks',
      ticked: ['wallThickness', 'scoop'],
    });
  });
});

describe('open_export in the panel', () => {
  it('opens the export window with the format and the split of the card', async () => {
    await exportSubject.reset();
    const [run] = await exportSubject.run([
      { name: OPEN_EXPORT, input: { kind: 'design', format: '3mf', split: true } },
    ]);
    expect(run.applied).toEqual({
      outcome: 'opened',
      button: 'header',
      kind: 'design',
      name: 'Screw bin',
      format: '3mf',
      split: true,
    });
    const state = useDesignerStore.getState();
    expect(state.ui.exportDialogOpen).toBe(true);
    expect(state.ui.exportSplit).toBe(true);
    expect(state.exportFileNameConfig.format).toBe('3mf');
    expect(counts.writes).toBe(0);
  });

  it('opens the Several sizes view with the ranges of the card', async () => {
    await exportSubject.reset();
    const range = { from: 1, to: 2, step: 1 };
    const [run] = await exportSubject.run([
      { name: OPEN_EXPORT, input: { kind: 'design', sizes: { width: range, depth: range } } },
    ]);
    const height = { from: 6.25, to: 6.25, step: 1 };
    expect(run.applied).toMatchObject({
      outcome: 'opened',
      kind: 'design',
      sizes: { width: range, depth: range, height },
    });
    const sizes = (run.applied as { sizes?: Record<string, number> }).sizes;
    expect((sizes?.bins ?? 0) + (sizes?.turned ?? 0) + (sizes?.unbuildable ?? 0)).toBe(4);
    const state = useDesignerStore.getState();
    expect(state.ui.exportDialogOpen).toBe(true);
    expect(state.ui.exportSizes).toEqual({ width: range, depth: range, height });
  });

  it('opens the export window of saved designs, from the library', async () => {
    await exportSubject.reset();
    const saved = await saveDesign({
      name: 'Pegs',
      params: useDesignerStore.getState().params,
      thumbnail: null,
      exportFileNameConfig: null,
    });
    if (!isOk(saved)) throw new Error('no design');
    const [run] = await exportSubject.run([
      { name: OPEN_EXPORT, input: { kind: 'designs', designIds: [saved.value.id] } },
    ]);
    expect(run.applied).toMatchObject({ outcome: 'opened', kind: 'designs', designs: 1 });
    expect(useDesignerStore.getState().ui.batchExport).toEqual({
      designIds: [saved.value.id],
      format: 'stl',
    });
  });

  it('refuses at the button when the print bed changed what the window would offer', async () => {
    await exportSubject.reset();
    const [run] = await exportSubject.run([{ name: OPEN_EXPORT, input: { kind: 'design' } }], () =>
      useLayoutStore.setState((state) => ({
        layout: { ...state.layout, printBedSize: 400, printBedDepth: 400 },
      }))
    );
    expect(run.applied).toMatchObject({ outcome: 'refused' });
    expect(useDesignerStore.getState().ui.exportDialogOpen).toBe(false);
  });

  it('answers at once from a tool with no export window', async () => {
    await exportSubject.reset();
    const cards = await prepareCalls(
      [{ id: 'toolu_x', name: OPEN_EXPORT, input: { kind: 'design' } }],
      t
    );
    expect(cards[0].settled).toMatchObject({ outcome: 'refused' });
    expect(useDesignerStore.getState().ui.exportDialogOpen).toBe(false);
  });
});

let windowOpens = 0;
let stopWindowWatch: (() => void) | null = null;

/** Counts each export window that opens, and each format or split that the card sets. */
function watchExportWindows(): void {
  windowOpens = 0;
  stopWindowWatch?.();
  const stops = [
    useViewStore.subscribe((state, before) => {
      if (state.layoutExportOpen && !before.layoutExportOpen) windowOpens += 1;
    }),
    useBaseplatePageStore.subscribe((state, before) => {
      if (state.exportDialogOpen && !before.exportDialogOpen) windowOpens += 1;
      if (state.exportFileNameConfig !== before.exportFileNameConfig) windowOpens += 1;
      if (state.splitExport !== before.splitExport) windowOpens += 1;
    }),
  ];
  stopWindowWatch = () => stops.forEach((stop) => stop());
}

const exportInput =
  (kind: string) =>
  (edits: readonly ProposalEdit[], extra: Readonly<Record<string, unknown>> = {}): unknown => ({
    ...(edits.reduce<unknown>((input, edit) => put(input, edit.path.split('.'), edit.value), {
      kind,
      format: 'stl',
    }) as object),
    ...extra,
  });

const layoutExportSubject: HostileSubject = {
  name: 'open_export of a layout',
  tool: OPEN_EXPORT,
  neighbour: PROPOSE_CHANGES,
  output: openExportData,
  valid: [
    { path: 'kind', value: 'layout' },
    { path: 'format', value: '3mf' },
  ],
  input: exportInput('layout'),
  named: () => null,
  at: () => null,
  numbers: [],
  lists: [],
  objects: [],
  scalars: ['kind', 'format', 'split'],
  texts: ['kind', 'format'],
  otherTargets: [{ layoutId: 'garage' }],
  reset: () => {
    resetAllStores();
    openLayout(
      createTestLayout({
        bins: [
          createTestBin({ id: binId('tray'), linkedDesignId: designId('tray') }),
          createTestBin({ id: binId('loose'), x: gridUnits(2) }),
        ],
      })
    );
    resetCounts();
    watchExportWindows();
  },
  run: (calls, beforeApply) =>
    panelRun(
      calls,
      {
        prepareChange: (call) => Promise.resolve(prepareLayoutExportCall(call)),
        preview: () => undefined,
        apply: (card) => Promise.resolve(applyLayoutExportCall(card)),
      },
      beforeApply
    ),
  retarget: () => useLayoutStore.setState({ activeLayoutId: layoutId('garage') }),
  writes: () => counts.writes + windowOpens,
  previews: () => counts.previews,
};

// The page exports a split only when each piece fits the print bed.
const exportedPlate: StoredBaseplateParams = {
  ...plate,
  splitOverride: { cols: [gridUnits(5), gridUnits(5)], rows: [gridUnits(4), gridUnits(4)] },
};

const baseplateExportSubject: HostileSubject = {
  ...layoutExportSubject,
  name: 'open_export of a baseplate',
  neighbour: PROPOSE_BASEPLATE_CHANGES,
  valid: [
    { path: 'kind', value: 'baseplate' },
    { path: 'format', value: '3mf' },
    { path: 'split', value: false },
  ],
  input: exportInput('baseplate'),
  reset: () => {
    resetAllStores();
    useBaseplatePageStore.setState({ exportDialogOpen: false, splitExport: true });
    openLayout(
      createTestLayout({
        baseplateParams: exportedPlate,
        drawer: { width: gridUnits(10), depth: gridUnits(8), height: heightUnits(12) },
      })
    );
    resetCounts();
    watchExportWindows();
  },
  run: (calls, beforeApply) =>
    panelRun(
      calls,
      {
        prepareChange: (call) => Promise.resolve(prepareBaseplateExportCall(call)),
        preview: () => undefined,
        apply: (card) => Promise.resolve(applyBaseplateExportCall(card)),
      },
      beforeApply
    ),
};

describe('open_export of a layout and a baseplate', () => {
  it('opens the layout export window with the format of the card', async () => {
    await layoutExportSubject.reset();
    const [run] = await layoutExportSubject.run([
      { name: OPEN_EXPORT, input: { kind: 'layout', format: '3mf' } },
    ]);
    expect(run.applied).toEqual({
      outcome: 'opened',
      button: 'header',
      kind: 'layout',
      name: useLayoutStore.getState().layout.name,
      format: '3mf',
      split: null,
      bins: 1,
      skipped: 1,
    });
    expect(useViewStore.getState()).toMatchObject({
      layoutExportOpen: true,
      layoutExportFormat: '3mf',
    });
    useViewStore.getState().setLayoutExportOpen(false);
    expect(useViewStore.getState().layoutExportFormat).toBeNull();
  });

  it('refuses at the button when the bins changed what the ZIP would hold', async () => {
    await layoutExportSubject.reset();
    const [run] = await layoutExportSubject.run(
      [{ name: OPEN_EXPORT, input: { kind: 'layout' } }],
      () =>
        useLayoutStore.setState((state) => ({
          layout: {
            ...state.layout,
            bins: state.layout.bins.map((bin) => ({ ...bin, linkedDesignId: designId('tray') })),
          },
        }))
    );
    expect(run.applied).toMatchObject({ outcome: 'refused' });
    expect(useViewStore.getState().layoutExportOpen).toBe(false);
  });

  it("opens the baseplate page's window with the format and the split of the card", async () => {
    await baseplateExportSubject.reset();
    const [run] = await baseplateExportSubject.run([
      { name: OPEN_EXPORT, input: { kind: 'baseplate', format: '3mf', split: false } },
    ]);
    expect(run.applied).toMatchObject({
      outcome: 'opened',
      kind: 'baseplate',
      format: '3mf',
      split: false,
    });
    expect(useBaseplatePageStore.getState()).toMatchObject({
      exportDialogOpen: true,
      splitExport: false,
      exportFileNameConfig: { format: '3mf' },
    });
  });

  it('refuses a kind of another tool, and opens nothing', async () => {
    await baseplateExportSubject.reset();
    const [run] = await baseplateExportSubject.run([
      { name: OPEN_EXPORT, input: { kind: 'layout' } },
    ]);
    expect(run.settled).toMatchObject({ outcome: 'refused' });
    expect(windowOpens).toBe(0);
  });
});

describe('propose_baseplate_changes with a center', () => {
  const run = async (input: Record<string, unknown>) => {
    await baseplateSubject.reset();
    const [one] = await baseplateSubject.run([
      { name: PROPOSE_BASEPLATE_CHANGES, input: { summary: 'Center', ...input } },
    ]);
    return { ...one, writes: baseplateSubject.writes(), previews: baseplateSubject.previews() };
  };

  it.each([
    'middle',
    '',
    '__proto__',
    'wholeCells '.repeat(500),
    null,
    true,
    4.5,
    ['wholeCells'],
    { toString: 'wholeCells' },
  ])('refuses %j before it writes or shows anything', async (center) => {
    const result = await run({ center });
    expect(proposeBaseplateChangesData.parse(result.settled)).toMatchObject({ outcome: 'refused' });
    expect(result).toMatchObject({ applied: null, writes: 0, previews: 0 });
  });

  it('refuses a center in a shaped drawer, and one beside a setting that the app refuses', async () => {
    const shaped = await run({ center: 'wholeCells' });
    expect(shaped.settled).toMatchObject({ outcome: 'refused', path: 'center' });
    expect(shaped).toMatchObject({ applied: null, writes: 0, previews: 0 });
    const mixed = await run({ center: 'wholeCells', set: [{ path: 'paddingLeft', value: 1e9 }] });
    expect(mixed.settled).toMatchObject({ outcome: 'refused', path: 'paddingLeft' });
    expect(mixed).toMatchObject({ applied: null, writes: 0, previews: 0 });
  });
});

describeHostileProposals(layoutSubject);
describeHostileProposals(layoutExportSubject);
describeHostileProposals(baseplateExportSubject);
describeHostileProposals(renameSubject);
describeHostileProposals(manageSubject);
describeHostileProposals(deleteSubject);
describeHostileProposals(binDesignsSubject);
describeHostileProposals(reportSubject);
describeHostileProposals(exportSubject);
describeHostileProposals(sizesSubject);
describeHostileProposals(designsSubject);
describeHostileProposals(copySettingsSubject);
describeHostileProposals(gridShiftSubject);
describeHostileProposals(drawerShapeSubject);
describeHostileProposals(lowProfileSubject);
describeHostileProposals(printBedSubject);
describeHostileProposals(baseplateSubject);
describeHostileProposals(appearanceSubject);
describeHostileProposals(designSubject);
describeHostileProposals(sizedDesignSubject);
describeHostileProposals(mergedDesignSubject);
describeHostileProposals(newDesignSubject);
describeHostileProposals(moreDesignsSubject);
describeHostileProposals(copySubject);
describeHostileProposals(cutoutSubject);
describeHostileProposals(raisedSubject);
describeHostileProposals(designPocketsSubject);
describeHostileProposals(designRaisedSubject);
describeHostileProposals(packSubject);
