import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SHARED_PREVIEW_ID } from '@/core/constants';
import { err, ok, storageNotFound } from '@/core/result';
import { useLayoutStore, useLibraryStore } from '@/core/store';
import { binId, gridUnits, heightUnits, layerId, layoutId } from '@/core/types';
import type { Bin, Layout } from '@/core/types';
import { useSharedPreviewStore } from '@/core/store/sharedPreview';
import { useSelectionStore } from '@/core/store/selection';
import type { Mutations } from '@/shared/contexts';
import { createTestLayout, resetAllStores } from '@/test/testUtils';
import { registerDesignStorePort, resetDesignStorePort } from '@/core/storage/designStorePort';
import type { DesignStorePort } from '@/core/storage/designStorePort';
import { designId } from '@/core/types';
import type { Exchange } from '@/agent/client/session';
import {
  createBinDesignsData,
  manageItemData,
  proposeAppearanceChangesData,
  proposeBaseplateChangesData,
  proposeChangesData,
  renameItemData,
  sendReportData,
} from '@/agent/contract';
import type { ChangeFinding, ReadPhotoOutlinesData } from '@/agent/contract';
import { prepareChanges } from '@/agent/reader/changes';
import { runReaderTool } from '@/agent/reader/readers';
import { registerMergeCheck, registerPlateSplit } from '@/features/ask-ai/adapter';
import type { LayoutChangeCheck } from '../adapter';
import { newestPhoto } from './askAiPhoto';
import { applyChange, prepareCalls, toolToOpen } from './browserCalls';
import type { ChangeCallData } from './browserCalls';
import { registerLinkedSlantResolver } from '@/shared/utils/placedSlant';
import { formatFindBuildCause } from '@/agent/contract/buildCause';
import { formatSeePreview } from '@/agent/contract/previewPicture';
import { PICTURE_MAX_BYTES, PICTURE_MAX_EDGE_PX } from '@/agent/contract/previewPicture';
import type { PreviewShot, PreviewView } from '@/agent/contract/previewPicture';
import { formatSeeLayout } from '@/agent/contract/layoutPicture';
import type { LayoutShot } from '@/agent/contract/layoutPicture';
import type { FindBuildCauseData } from '@/agent/contract/buildCause';
import type { OpenDesign } from '@/agent/reader/designs';
import type { BrowserCall } from '@/agent/client/session';
import { downscalePhoto } from '@/shared/photo';
import { originalOf } from './askAiPhoto';
import { readPhotoOutlines } from './photoTrace';
import { prepareAppearanceCall } from './appearanceCalls';
import { prepareBaseplateCall } from './baseplateCalls';
import { prepareBinDesignsCall } from './binDesignCalls';
import { PREPARE_FAILED, PREPARE_FAILED_GENERAL } from '@/agent/contract/prepareFailure';
import { prepareManageCall } from './manageCalls';
import { prepareRenameCall } from './renameCalls';
import { prepareReportCall } from './reportCalls';
import type * as EventsErrors from '@/shared/analytics/posthog/eventsErrors';

vi.mock('./photoTrace', () => ({ readPhotoOutlines: vi.fn() }));
vi.mock(import('./askAiPhoto'), async (original) => ({
  ...(await original()),
  originalOf: vi.fn(),
}));
vi.mock(import('@/shared/photo'), async (original) => ({
  ...(await original()),
  downscalePhoto: vi.fn(),
}));
// The real code, with spies that a test can make throw.
vi.mock('@/agent/reader/changes', { spy: true });
vi.mock('@/agent/reader/readers', { spy: true });
vi.mock('./appearanceCalls', { spy: true });
vi.mock('./baseplateCalls', { spy: true });
vi.mock('./binDesignCalls', { spy: true });
vi.mock('./manageCalls', { spy: true });
vi.mock('./renameCalls', { spy: true });
vi.mock('./reportCalls', { spy: true });
const captured = vi.hoisted(() => vi.fn());
vi.mock('@/shared/analytics/posthog/eventsErrors', async (importOriginal) => ({
  ...(await importOriginal<typeof EventsErrors>()),
  captureException: captured,
}));

const t = (key: string, vars?: Record<string, unknown>): string =>
  vars ? `${key} ${JSON.stringify(vars)}` : key;
const base = createTestLayout();
const pliers: Bin = {
  id: binId('a'),
  layerId: layerId('layer1'),
  x: gridUnits(0),
  y: gridUnits(0),
  width: gridUnits(2),
  depth: gridUnits(2),
  height: heightUnits(3),
  category: base.categories[0].id,
  label: 'Pliers',
  notes: '',
};
const addAt = (x: number) => ({
  summary: 'Add M3',
  ops: [
    { op: 'addBin', ref: 'm3', layer: { id: 'layer1' }, x, y: 0, width: 1, depth: 1, height: 3 },
  ],
});

const openPreview = (layout: Layout, source?: 'plan'): void => {
  useLayoutStore.setState({ layout, activeLayoutId: SHARED_PREVIEW_ID });
  useSharedPreviewStore
    .getState()
    .setSharedLayoutPreview(
      layout,
      layout.name,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      source
    );
};

beforeEach(() => {
  resetAllStores();
  captured.mockClear();
  const layout = createTestLayout({ name: 'Desk', bins: [pliers] });
  useLayoutStore.setState({ layout, activeLayoutId: layoutId('desk') });
  useLibraryStore.setState({
    library: {
      ...useLibraryStore.getState().library,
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
            binCount: 1,
            layerCount: 1,
            binMap: [],
          },
        },
      ],
    },
  });
});

describe('prepareCalls', () => {
  it('reads the open layout from the editor, with the text that the model reads', async () => {
    const [read] = await prepareCalls([{ id: 'r', name: 'read_my_layout', input: {} }], t);
    expect(read).toMatchObject({
      id: 'r',
      unavailable: false,
      title: 'askAi.read.layout {"name":"Desk"}',
    });
    expect(read?.preview).toContain('"Pliers" (id "a")');
  });

  it("reads the layout editor's warnings with the open layout, from the tool that gives them", async () => {
    const screen = {
      findings: [{ code: 'binsInStash' as const, severity: 'warning' as const, count: 1 }],
    };
    const read = (layoutScreen?: () => typeof screen | null) =>
      prepareCalls([{ id: 'r', name: 'read_my_layout', input: {} }], t, { layoutScreen });
    const [shown] = await read(() => screen);
    expect(shown?.data).toMatchObject({ screen });
    expect(shown?.preview).toContain('What the layout editor shows now:');
    const [plain] = await read();
    expect(plain?.data).not.toHaveProperty('screen');
    expect(plain?.preview).not.toContain('What the layout editor shows now:');
  });

  it('names the bins that the editor selects in the read of the open layout', async () => {
    useSelectionStore.getState().setSelectedBin(binId('a'));
    const [read] = await prepareCalls([{ id: 'r', name: 'read_my_layout', input: {} }], t);
    expect(read?.preview).toContain('Selected in the editor: "Pliers" (id "a").');
    useSelectionStore.getState().setSelectedBin(null);
    const [plain] = await prepareCalls([{ id: 'r', name: 'read_my_layout', input: {} }], t);
    expect(plain?.preview).toContain('No bin is selected in the editor.');
  });

  it('runs the merge check that the shell registers on the bins of a layout read', async () => {
    const call = { id: 'r', name: 'read_my_layout', input: { mergeBins: ['a', 'a'] } };
    const merge = { outcome: 'refused', reason: { kind: 'too-few-bins', count: 1 } } as const;
    const check = vi.fn(() => merge);
    registerMergeCheck(() => Promise.resolve(check));
    try {
      const layoutScreen = () => ({ findings: [] });
      const [read] = await prepareCalls([call], t, { layoutScreen });
      expect(read).toMatchObject({ unavailable: false, data: { merge, screen: { findings: [] } } });
      expect(read?.preview).toMatch(/What the layout editor shows now:[^]*\nMerge check: the app/);
      expect(check).toHaveBeenCalledWith([pliers], useLayoutStore.getState().layout);
    } finally {
      registerMergeCheck(null);
    }
  });

  it('marks a change for the reader to decide, and sends one that the app refused at once', async () => {
    const [ready, unknown] = await prepareCalls(
      [
        { id: 'c1', name: 'propose_changes', input: addAt(3) },
        { id: 'x', name: 'delete_everything', input: {} },
      ],
      t
    );
    expect(ready).toMatchObject({ kind: 'change', title: 'Add M3', unavailable: false });
    expect(ready?.settled).toBeUndefined();
    expect(unknown).toMatchObject({ unavailable: true, outdated: true });
    const [refused] = await prepareCalls(
      [{ id: 'c2', name: 'propose_changes', input: addAt(0) }],
      t
    );
    expect(refused?.settled).toMatchObject({ outcome: 'refused', change: 1 });
  });

  it('sends back every set of a request with more than one, as one Apply must be one Undo', async () => {
    const calls = await prepareCalls(
      [
        { id: 'c1', name: 'propose_changes', input: addAt(3) },
        { id: 'r', name: 'read_my_layout', input: {} },
        { id: 'c2', name: 'propose_changes', input: addAt(4) },
      ],
      t
    );
    const refused = {
      outcome: 'refused',
      change: null,
      reason: expect.stringContaining('one propose_changes call'),
    };
    expect(calls).toMatchObject([
      { id: 'c1', kind: 'change', settled: refused },
      { id: 'r', unavailable: false },
      { id: 'c2', kind: 'change', settled: refused },
    ]);
    expect(calls[1]?.settled).toBeUndefined();
  });

  it('reads the preview that the editor shows as a preview, and lists none as open', async () => {
    useLayoutStore.setState({
      layout: createTestLayout({ name: 'Cutlery plan', bins: [pliers] }),
      activeLayoutId: SHARED_PREVIEW_ID,
    });
    const [read, list] = await prepareCalls(
      [
        { id: 'r', name: 'read_my_layout', input: {} },
        { id: 'l', name: 'list_my_layouts', input: {} },
      ],
      t
    );
    expect(read).toMatchObject({
      data: { layout: { name: 'Cutlery plan' }, preview: true },
      title: 'askAi.read.preview {"name":"Cutlery plan"}',
    });
    expect(list?.data).toMatchObject({ layouts: [{ id: 'desk', active: false }] });
  });
});

describe('applyChange', () => {
  it('runs the set again on the layout as it is now, then applies it as one command', async () => {
    const [call] = await prepareCalls([{ id: 'c', name: 'propose_changes', input: addAt(3) }], t);
    if (!call) throw new Error('no call');
    const applyChangeSet = vi.fn(() => ok({ refs: { m3: 'bin-9' } }));
    const mutations = { applyChangeSet } as unknown as Mutations;
    expect(await applyChange(call, mutations)).toEqual({
      outcome: 'applied',
      added: { m3: 'bin-9' },
    });
    expect(applyChangeSet).toHaveBeenCalledWith(
      expect.objectContaining({ layoutId: 'desk', summary: 'Add M3' })
    );

    // A bin drawn on that spot after the preview: the set no longer fits.
    useLayoutStore.setState({
      layout: {
        ...useLayoutStore.getState().layout,
        bins: [
          pliers,
          { ...pliers, id: binId('b'), x: gridUnits(3), width: gridUnits(1), depth: gridUnits(1) },
        ],
      },
    });
    applyChangeSet.mockClear();
    expect(await applyChange(call, mutations)).toMatchObject({ outcome: 'refused', change: 1 });
    expect(applyChangeSet).not.toHaveBeenCalled();
  });

  it('applies a set only to the layout that it was made for', async () => {
    const [call] = await prepareCalls([{ id: 'c', name: 'propose_changes', input: addAt(3) }], t);
    if (!call) throw new Error('no call');
    const applyChangeSet = vi.fn(() => ok({ refs: { m3: 'bin-9' } }));
    const mutations = { applyChangeSet } as unknown as Mutations;
    useLayoutStore.setState({ activeLayoutId: layoutId('shop') });
    expect(await applyChange(call, mutations)).toMatchObject({
      outcome: 'refused',
      change: null,
      reason: expect.stringContaining('another layout'),
    });
    expect(applyChangeSet).not.toHaveBeenCalled();
    useLayoutStore.setState({ activeLayoutId: layoutId('desk') });
    expect(await applyChange(call, mutations)).toMatchObject({ outcome: 'applied' });
  });

  it('proposes and applies a set on the open unsaved plan', async () => {
    const plan = createTestLayout({ name: 'Cutlery plan', bins: [pliers] });
    openPreview(plan, 'plan');
    const [call] = await prepareCalls([{ id: 'c', name: 'propose_changes', input: addAt(3) }], t);
    if (!call) throw new Error('no call');
    expect(call).toMatchObject({ unavailable: false, data: { layoutId: SHARED_PREVIEW_ID } });
    expect(call.settled).toBeUndefined();
    const applyChangeSet = vi.fn(() => ok({ refs: { m3: 'bin-9' } }));
    const mutations = { applyChangeSet } as unknown as Mutations;
    expect(await applyChange(call, mutations)).toEqual({
      outcome: 'applied',
      added: { m3: 'bin-9' },
    });
    expect(applyChangeSet).toHaveBeenCalledWith(
      expect.objectContaining({ layoutId: SHARED_PREVIEW_ID })
    );
  });

  it('refuses a plan card once a shared layout or another plan replaced the plan', async () => {
    openPreview(createTestLayout({ name: 'Cutlery plan', bins: [pliers] }), 'plan');
    const [call] = await prepareCalls([{ id: 'c', name: 'propose_changes', input: addAt(3) }], t);
    if (!call) throw new Error('no call');
    const applyChangeSet = vi.fn(() => ok({ refs: { m3: 'bin-9' } }));
    const mutations = { applyChangeSet } as unknown as Mutations;

    openPreview(createTestLayout({ name: 'Shared', bins: [pliers] }));
    expect(await applyChange(call, mutations)).toMatchObject({
      outcome: 'refused',
      change: null,
      reason: expect.stringContaining('another layout'),
    });

    openPreview(createTestLayout({ name: 'Tools plan', bins: [] }), 'plan');
    expect(await applyChange(call, mutations)).toMatchObject({
      outcome: 'refused',
      reason: expect.stringContaining('another layout'),
    });
    expect(applyChangeSet).not.toHaveBeenCalled();
  });

  it('reports what the command refused', async () => {
    const [call] = await prepareCalls([{ id: 'c', name: 'propose_changes', input: addAt(3) }], t);
    if (!call) throw new Error('no call');
    const mutations = {
      applyChangeSet: () =>
        err({
          type: 'LayoutError',
          code: 'LAYOUT_INVALID_OPERATION',
          operation: 'x',
          reason: 'No.',
        }),
    } as unknown as Mutations;
    expect(await applyChange(call, mutations)).toMatchObject({ outcome: 'refused', change: null });
  });
});

describe('the checks of a layout change', () => {
  const overlap: ChangeFinding = {
    code: 'binsOverlap',
    severity: 'problem',
    count: 2,
    names: ['M3', 'Pliers'],
    added: true,
  };
  const binsOf = (layout: Layout): string[] => layout.bins.map((bin) => bin.label);
  const prepareWith = async (check: LayoutChangeCheck | Promise<never>) => {
    const [call] = await prepareCalls([{ id: 'c', name: 'propose_changes', input: addAt(3) }], t, {
      loadLayoutCheck: () => (check instanceof Promise ? check : Promise.resolve(check)),
    });
    if (!call) throw new Error('no call');
    return call;
  };
  const applied = (refs: Record<string, string>) =>
    ({ applyChangeSet: () => ok({ refs }) }) as unknown as Mutations;

  it('runs the checks on the proposed layout against the live one, for the card', async () => {
    const check = vi.fn<LayoutChangeCheck>(() => ({ findings: [overlap] }));
    const call = await prepareWith(check);
    expect(call.data).toMatchObject({ findings: [overlap] });
    expect((call.data as ChangeCallData).check).toBe(check);
    const [proposed, live] = check.mock.calls[0] ?? [];
    expect(binsOf(proposed ?? base)).toEqual(['Pliers', '']);
    expect(live).toBe(useLayoutStore.getState().layout);
  });

  it('puts the findings of the applied layout in the applied data', async () => {
    const check = vi.fn<LayoutChangeCheck>(() => ({ findings: [] }));
    const call = await prepareWith(check);
    const live = useLayoutStore.getState().layout;
    check.mockReturnValue({ findings: [overlap] });
    expect(await applyChange(call, applied({ m3: 'bin-9' }))).toEqual({
      outcome: 'applied',
      added: { m3: 'bin-9' },
      findings: [overlap],
    });
    const [proposed, before] = check.mock.calls.at(-1) ?? [];
    expect(binsOf(proposed ?? base)).toEqual(['Pliers', '']);
    expect(before).toBe(live);
  });

  it('marks the checks as failed when they throw or do not load, and never as clean', async () => {
    const throwing = await prepareWith(() => {
      throw new Error('registry');
    });
    expect(throwing.data).toMatchObject({ checksFailed: true });
    expect(throwing.data).not.toHaveProperty('findings');
    expect(await applyChange(throwing, applied({}))).toEqual({
      outcome: 'applied',
      added: {},
      checksFailed: true,
    });

    const unloaded = await prepareWith(Promise.reject(new Error('chunk')));
    expect(unloaded.data).toMatchObject({ checksFailed: true });
    expect(unloaded.data).not.toHaveProperty('check');
    expect(await applyChange(unloaded, applied({}))).toEqual({
      outcome: 'applied',
      added: {},
      checksFailed: true,
    });
  });

  it('sends no findings from a tool without checks', async () => {
    const [call] = await prepareCalls([{ id: 'c', name: 'propose_changes', input: addAt(3) }], t);
    if (!call) throw new Error('no call');
    expect(call.data).not.toHaveProperty('findings');
    expect(await applyChange(call, applied({}))).toEqual({ outcome: 'applied', added: {} });
  });
});

describe('a request with changes for two tools', () => {
  it('sends both back at once, since one Apply would approve both', async () => {
    const prepared = await prepareCalls(
      [
        { id: 'l', name: 'propose_changes', input: addAt(3) },
        {
          id: 'b',
          name: 'propose_baseplate_changes',
          input: { summary: 'Magnets', set: [{ path: 'magnetHoles', value: true }] },
        },
      ],
      t
    );
    expect(prepared.map((call) => call.settled)).toEqual([
      expect.objectContaining({ outcome: 'refused' }),
      expect.objectContaining({ outcome: 'refused' }),
    ]);
  });
});

describe('a read that this browser cannot run', () => {
  it.each([
    ['read_my_design', 'askAi.step.readDesign'],
    ['read_my_layout', 'askAi.step.readLayout'],
    ['see_preview', 'askAi.step.seePreview'],
    ['a_newer_read', 'askAi.read.unknown'],
  ])('is named on its card: %s', async (name, title) => {
    const [call] = await prepareCalls([{ id: 'r', name, input: { odd: 1 } }], t);
    expect(call).toMatchObject({ title, unavailable: true });
  });
});

describe('a design change', () => {
  const design = {
    id: 'd',
    name: 'propose_design_changes',
    input: { summary: 'Taller', target: 'open', set: [{ path: 'height', value: 6 }] },
  };

  it("goes to the tool's own preparer", async () => {
    const own = {
      id: 'd',
      kind: 'change' as const,
      title: 'Taller',
      preview: null,
      data: null,
      unavailable: false,
    };
    const [call] = await prepareCalls([design], t, { prepareChange: () => Promise.resolve(own) });
    expect(call).toBe(own);
  });

  it('asks for the bin designer when the tool on screen cannot prepare it', async () => {
    const [call] = await prepareCalls([design], t);
    expect(call).toMatchObject({ unavailable: true, data: { tool: 'design' } });
    const [elsewhere] = await prepareCalls([design], t, {
      prepareChange: () => Promise.resolve(null),
    });
    expect(elsewhere).toMatchObject({ unavailable: true, data: { tool: 'design' } });
  });

  it('refuses a change that the bin designer fails to prepare, and reports the error', async () => {
    const error = new Error('offline');
    for (const name of ['propose_design_changes', 'propose_cutout_changes']) {
      captured.mockClear();
      const [failed] = await prepareCalls([{ ...design, name }], t, {
        prepareChange: () => Promise.reject(error),
      });
      expect(failed).toEqual({
        id: 'd',
        kind: 'change',
        title: 'Taller',
        preview: null,
        data: null,
        unavailable: false,
        settled: { outcome: 'refused', path: null, reason: PREPARE_FAILED },
      });
      expect(captured).toHaveBeenCalledExactlyOnceWith(error, {
        source: 'ask_ai_prepare_change',
        tool: name,
      });
    }
  });

  it('goes back at once with a change for another tool, or a second design change', async () => {
    const mixed = await prepareCalls(
      [design, { id: 'l', name: 'propose_changes', input: addAt(3) }],
      t
    );
    expect(mixed.map((call) => call.settled)).toEqual([
      expect.objectContaining({ outcome: 'refused' }),
      expect.objectContaining({ outcome: 'refused' }),
    ]);
    const twice = await prepareCalls([design, { ...design, id: 'e' }], t);
    expect(twice.map((call) => call.settled)).toEqual([
      expect.objectContaining({ reason: expect.stringContaining('one set of design changes') }),
      expect.objectContaining({ reason: expect.stringContaining('one set of design changes') }),
    ]);
  });
});

describe('the design and baseplate reads', () => {
  const port = {
    listDesignSummaries: () =>
      Promise.resolve(
        ok([
          {
            id: designId('tray'),
            name: 'Tray',
            createdAt: '2026-11-01T00:00:00.000Z',
            updatedAt: '2026-11-02T00:00:00.000Z',
            params: { width: 3, depth: 2, height: 3 },
            thumbnail: null,
            remixed: false,
            untouched: false,
            versionDates: [],
          },
        ])
      ),
    loadDesign: (id: string) =>
      Promise.resolve(
        id === 'tray'
          ? ok({
              id: designId('tray'),
              name: 'Tray',
              params: { width: 3, depth: 2, height: 3 },
              updatedAt: '2026-11-02T00:00:00.000Z',
            })
          : id === 'kobo'
            ? ok({
                id: designId('kobo'),
                name: 'Kobo tray',
                kind: 'importedMesh',
                envelope: { width: 2, depth: 3, gridUnitMm: 42, heightUnitMm: 7 },
                structure: { kind: 'importedMesh', heightUnits: 6 },
                updatedAt: '2026-11-02T00:00:00.000Z',
              })
            : err(storageNotFound(`Design '${id}' not found`))
      ),
  } as unknown as DesignStorePort;

  beforeEach(() => registerDesignStorePort(port));
  afterEach(() => resetDesignStorePort());

  it('reads the open design from the adapter and the saved ones from the store', async () => {
    const open = () => ({ id: null, name: 'Untitled', params: { width: 1, depth: 1, height: 6 } });
    const [current, listed, plate] = await prepareCalls(
      [
        { id: 'd', name: 'read_my_design', input: {} },
        { id: 'l', name: 'list_my_designs', input: {} },
        { id: 'b', name: 'read_my_baseplate', input: {} },
      ],
      t,
      { openDesign: open }
    );
    expect(current).toMatchObject({
      unavailable: false,
      title: 'askAi.read.design {"name":"Untitled"}',
      data: { design: { id: null, open: true, settings: { width: 1, depth: 1, height: 6 } } },
    });
    expect(current.preview).toContain(
      'Bin design "Untitled" (open in the bin designer, not saved yet)'
    );
    expect(listed).toMatchObject({ title: 'askAi.read.designs {"count":1}' });
    expect(plate).toMatchObject({
      title: 'askAi.read.baseplate {"name":"Desk"}',
      data: { baseplate: { layout: 'Desk' } },
    });
  });

  it('adds the split that the shell registers to the baseplate read', async () => {
    const split = {
      outcome: 'one-piece' as const,
      custom: false,
      pieces: 1,
      columns: 1,
      rows: 1,
      bedLoads: 1,
      sizes: [],
      overBed: 0,
      marginRails: 0,
    };
    registerPlateSplit(() => Promise.resolve(() => split));
    try {
      const [plate] = await prepareCalls([{ id: 'b', name: 'read_my_baseplate', input: {} }], t);
      expect(plate).toMatchObject({ data: { baseplate: { layout: 'Desk', split } } });
    } finally {
      registerPlateSplit(null);
    }
    const [plain] = await prepareCalls([{ id: 'b', name: 'read_my_baseplate', input: {} }], t);
    expect(plain.data).toMatchObject({ baseplate: { layout: 'Desk' } });
    const screen = { build: 'building' as const, proposal: false, failure: null, findings: [] };
    const [shown] = await prepareCalls([{ id: 'b', name: 'read_my_baseplate', input: {} }], t, {
      baseplateScreen: () => screen,
    });
    expect(shown).toMatchObject({ data: { baseplate: { layout: 'Desk', screen } } });
    expect(shown.preview).toContain('What the baseplate tool shows now:');
    expect((plain.data as { baseplate: Record<string, unknown> }).baseplate).not.toHaveProperty(
      'split'
    );
  });

  it("reads the open design's pockets, with the floor that the designer gives", async () => {
    const open = () => ({
      id: 'd1',
      name: 'Tool tray',
      params: {
        cutouts: [{ id: 'c1', shape: 'circle', x: 4, y: 4, width: 20, depth: 20, cutDepth: 10 }],
      },
      board: { width: 81.5, depth: 39.5, shaped: false, solid: true },
    });
    const [pockets, none] = await prepareCalls(
      [{ id: 'p', name: 'read_my_cutouts', input: {} }],
      t,
      { openDesign: open }
    ).then(async (first) => [
      ...first,
      ...(await prepareCalls([{ id: 'n', name: 'read_my_cutouts', input: {} }], t)),
    ]);
    expect(pockets).toMatchObject({
      unavailable: false,
      title: 'askAi.read.cutouts {"name":"Tool tray"}',
      data: { cutouts: { total: 1, pockets: [{ id: 'c1', shape: 'circle' }] } },
    });
    expect(pockets?.preview).toContain('- id "c1": circle, 20 mm across at x 4, y 4, 10 mm deep.');
    expect(none).toMatchObject({ title: 'askAi.read.noCutouts', data: { missing: 'notOpen' } });
  });

  it('reads a saved design by its id, and says when there is none', async () => {
    const [tray, gone] = await prepareCalls(
      [
        { id: 't', name: 'read_my_design', input: { designId: 'tray' } },
        { id: 'g', name: 'read_my_design', input: { designId: 'gone' } },
      ],
      t
    );
    expect(tray).toMatchObject({
      data: { design: { id: 'tray', open: false, modified: '2026-11-02' }, missing: null },
    });
    expect(gone).toMatchObject({ data: { design: null, missing: 'notFound' } });
  });

  it('titles the read of a design that is not a bin with its name', async () => {
    const [read] = await prepareCalls(
      [{ id: 'k', name: 'read_my_design', input: { designId: 'kobo' } }],
      t
    );
    expect(read).toMatchObject({
      title: 'askAi.read.design {"name":"Kobo tray"}',
      data: { design: null, missing: 'notBin', name: 'Kobo tray', item: { kind: 'importedMesh' } },
    });
  });

  it('says that no design is open outside the bin designer', async () => {
    const [read] = await prepareCalls([{ id: 'd', name: 'read_my_design', input: {} }], t);
    expect(read).toMatchObject({
      unavailable: false,
      title: 'askAi.read.noDesign',
      data: { design: null, missing: 'notOpen' },
    });
  });
});

describe('the read of the tools in a photo', () => {
  const photo = { data: '/9j/', width: 640, height: 480 };
  const traced: ReadPhotoOutlinesData = {
    photo: {
      widthPx: 640,
      heightPx: 480,
      scale: { kind: 'paper' },
      tools: [
        {
          id: 't1',
          longPx: 400,
          shortPx: 100,
          longMm: 160,
          shortMm: 52,
          box: [10, 40, 50, 60],
          holes: 0,
        },
      ],
      found: 3,
    },
  };
  const gone = new AbortController().signal;
  const read = (input: unknown, sent: typeof photo | null = photo) =>
    prepareCalls([{ id: 'p', name: 'read_photo_outlines', input }], t, {
      photo: () => sent,
      gone: (left) => (left === photo ? gone : new AbortController().signal),
    }).then(([call]) => call);

  beforeEach(() => {
    vi.mocked(readPhotoOutlines).mockReset().mockResolvedValue(traced);
  });

  it('traces the photo of the chat, and sends the trace with no question to the reader', async () => {
    const call = await read({});

    // A signal joined from the photo's and Stop's: the next test aborts each.
    expect(readPhotoOutlines).toHaveBeenCalledWith(photo, expect.any(AbortSignal));
    expect(call).toEqual({
      id: 'p',
      title: '',
      preview: null,
      data: traced,
      unavailable: false,
      settled: traced,
    });
  });

  it('passes the length that the reader gave to the read', async () => {
    const known = { tool: 't3', longMm: 250 };

    await read({ known });

    expect(readPhotoOutlines).toHaveBeenCalledWith(photo, expect.any(AbortSignal), known);
  });

  it('passes the ticket of the turn to the read, so a model can trace the photo for it', async () => {
    const ticket = { turn: 'turn-1' };
    await prepareCalls([{ id: 'p', name: 'read_photo_outlines', input: {}, ticket }], t, {
      photo: () => photo,
      gone: () => gone,
    });
    expect(readPhotoOutlines).toHaveBeenCalledWith(
      photo,
      expect.any(AbortSignal),
      undefined,
      ticket
    );
  });

  it('stops the trace when its photo leaves the chat, and on Stop or a new question', async () => {
    const during = async (
      end: (leave: AbortController, stop: AbortController) => void
    ): Promise<boolean | undefined> => {
      const leave = new AbortController();
      const stop = new AbortController();
      let aborted: boolean | undefined;
      vi.mocked(readPhotoOutlines).mockImplementation((_photo, signal) => {
        end(leave, stop);
        aborted = signal?.aborted;
        return Promise.resolve(traced);
      });
      const read = { id: 'p', name: 'read_photo_outlines', input: {} };
      await prepareCalls([read], t, {
        photo: () => photo,
        gone: () => leave.signal,
        signal: stop.signal,
      });
      return aborted;
    };

    expect(await during(() => undefined)).toBe(false);
    expect(await during((leave) => leave.abort())).toBe(true);
    expect(await during((_leave, stop) => stop.abort())).toBe(true);
  });

  it('keeps a trace that outlives its read tied to the photo, so it stops when the photo leaves', async () => {
    // The read gives up at its time limit while the trace goes on.
    let held: AbortSignal | undefined;
    vi.mocked(readPhotoOutlines).mockImplementation((_photo, signal) => {
      held = signal;
      return Promise.resolve(traced);
    });
    const leave = new AbortController();
    const read = { id: 'p', name: 'read_photo_outlines', input: {} };
    await prepareCalls([read], t, {
      photo: () => photo,
      gone: () => leave.signal,
      signal: new AbortController().signal,
    });

    expect(held?.aborted).toBe(false);
    leave.abort();
    expect(held?.aborted).toBe(true);
  });

  it('says so when the page holds no photo, also with no source of one', async () => {
    vi.mocked(readPhotoOutlines).mockResolvedValue({ photo: null, missing: 'noPhoto' });

    const call = await read({}, null);

    expect(readPhotoOutlines).toHaveBeenCalledWith(null, undefined);
    expect(call).toMatchObject({ settled: { photo: null, missing: 'noPhoto' } });
    vi.mocked(readPhotoOutlines).mockClear();
    await prepareCalls([{ id: 'p', name: 'read_photo_outlines', input: {} }], t);
    expect(readPhotoOutlines).toHaveBeenCalledWith(null, undefined);
  });

  it('is unavailable for an input that the read does not take, and for a tracer that throws', async () => {
    expect(await read({ photo: 'other' })).toMatchObject({ unavailable: true, data: null });
    expect(readPhotoOutlines).not.toHaveBeenCalled();

    vi.mocked(readPhotoOutlines).mockRejectedValue(new Error('no tracer'));
    const thrown = await read({});

    expect(thrown).toMatchObject({ unavailable: true, data: null });
    expect(thrown).not.toHaveProperty('settled');
  });

  it('takes the newest photo of the chat, also from a question behind the divider', () => {
    const asked = (id: number, sent?: typeof photo): Exchange => ({ id, photo: sent }) as Exchange;
    const older = { ...photo, width: 320 };

    expect(newestPhoto([asked(1, older), asked(2, photo), asked(3)])).toBe(photo);
    expect(newestPhoto([asked(1, older), asked(2)])).toBe(older);
    // A condensed chat keeps the question of a waiting change after the divider, behind newer ones.
    expect(newestPhoto([asked(2, photo), asked(1, older), asked(3)])).toBe(photo);
    expect(newestPhoto([asked(1)])).toBeNull();
    expect(newestPhoto([])).toBeNull();
  });
});

describe('a layout change that links bins to a design', () => {
  const listed = vi.fn(() =>
    Promise.resolve(
      ok([
        { id: designId('tray'), name: 'Tray' },
        { id: designId('other'), name: 'Other' },
      ])
    )
  );
  const linkTo = (design: string | null) => ({
    summary: 'Link the bin',
    ops: [{ op: 'updateBin', bin: { id: 'a' }, set: { design } }],
  });
  const prepare = async (input: unknown) =>
    (await prepareCalls([{ id: 'c', name: 'propose_changes', input }], t))[0];

  beforeEach(() => {
    listed.mockClear();
    registerDesignStorePort({ listDesignSummaries: listed } as unknown as DesignStorePort);
    registerLinkedSlantResolver((id) =>
      id === 'tray' ? { width: 2, depth: 2, height: 3 } : undefined
    );
  });
  afterEach(() => {
    resetDesignStorePort();
    registerLinkedSlantResolver(null);
  });

  it('carries the name of each design that the set names, for the card', async () => {
    const card = await prepare(linkTo('tray'));
    expect(card).toMatchObject({ kind: 'change', unavailable: false });
    expect(card?.settled).toBeUndefined();
    expect((card?.data as ChangeCallData).designs).toEqual({ tray: 'Tray' });
  });

  it('reads no design for a set with no link, and carries no names', async () => {
    for (const input of [addAt(3), linkTo(null)]) {
      const card = await prepare(input);
      expect(card?.data).not.toHaveProperty('designs');
    }
    expect(listed).not.toHaveBeenCalled();
  });

  it('sends a link to a design that the reader does not have back at once', async () => {
    const card = await prepare(linkTo('gone'));
    expect(card?.settled).toMatchObject({
      outcome: 'refused',
      change: 1,
      reason: expect.stringContaining('list_my_designs'),
    });
  });

  it('prepares on the layout that is open when the names arrive', async () => {
    listed.mockImplementationOnce(() => {
      useLayoutStore.setState({ activeLayoutId: layoutId('shop') });
      return Promise.resolve(ok([{ id: designId('tray'), name: 'Tray' }]));
    });
    const card = await prepare(linkTo('tray'));
    expect((card?.data as ChangeCallData).layoutId).toBe('shop');
  });

  it('still prepares the card when the design store fails', async () => {
    listed.mockRejectedValueOnce(new Error('idb'));
    const card = await prepare(linkTo('tray'));
    expect(card).toMatchObject({ kind: 'change', unavailable: false });
    expect(card?.data).not.toHaveProperty('designs');
  });
});

describe('toolToOpen', () => {
  const call = (name: string, input: unknown = {}, id = name) => ({ id, name, input });
  const newDesign = call('propose_design_changes', { target: 'new' });

  it('names the tool of the one change in a request', () => {
    expect(toolToOpen([call('propose_changes')])).toBe('layout');
    expect(toolToOpen([call('propose_baseplate_changes')])).toBe('baseplate');
    expect(toolToOpen([call('read_my_design'), newDesign])).toBe('designer');
    expect(toolToOpen([call('propose_design_changes', { target: 'copy' })])).toBe('designer');
  });

  it("names the tool of a layout's or a baseplate's export, and no tool for a design's", () => {
    expect(toolToOpen([call('open_export', { kind: 'layout' })])).toBe('layout');
    expect(toolToOpen([call('open_export', { kind: 'baseplate' })])).toBe('baseplate');
    expect(toolToOpen([call('open_export', { kind: 'design' })])).toBeNull();
    expect(toolToOpen([call('open_export', { kind: 'designs', designIds: ['a'] })])).toBe(
      'designer'
    );
    expect(toolToOpen([call('open_export', { kind: 'labelPlates' })])).toBeNull();
    expect(toolToOpen([call('open_export', null)])).toBeNull();
    expect(toolToOpen([call('open_copy_settings', { toIds: ['a'] })])).toBe('designer');
  });

  it('names no tool for a change to the open design, which the reader opens', () => {
    expect(toolToOpen([call('propose_design_changes', { target: 'open' })])).toBeNull();
    expect(toolToOpen([call('propose_design_changes', null)])).toBeNull();
    expect(toolToOpen([call('propose_cutout_changes')])).toBeNull();
  });

  it('names no tool for a request with no change or with several, which the app refuses', () => {
    expect(toolToOpen([])).toBeNull();
    expect(toolToOpen([call('read_my_layout')])).toBeNull();
    expect(
      toolToOpen([call('propose_changes', {}, 'a'), call('propose_changes', {}, 'b')])
    ).toBeNull();
    expect(toolToOpen([call('propose_changes'), newDesign])).toBeNull();
    expect(toolToOpen([newDesign, call('propose_cutout_changes')])).toBeNull();
  });
});

describe('the cause read', () => {
  const search = { id: 'f', name: 'find_build_cause', input: {} };
  const culprit: FindBuildCauseData = {
    outcome: 'culprit',
    design: 'Tray',
    failure: 'Fuse failed',
    culprit: { kind: 'feature', id: 'handles' },
    fix: { tool: 'propose_design_changes', set: [{ path: 'handles.enabled', value: false }] },
  };
  const open = (findCause: OpenDesign['findCause']) => (): OpenDesign => ({
    id: null,
    name: 'Tray',
    params: { width: 3, depth: 2, height: 6 },
    findCause,
  });
  const withSignal = (calls: BrowserCall[], design: () => OpenDesign | null, signal: AbortSignal) =>
    prepareCalls(calls, t, { openDesign: design, signal });

  it("runs the search on the open design with the chat's signal, and shows what the model reads", async () => {
    const stop = new AbortController();
    const findCause = vi.fn(() => Promise.resolve(culprit));
    const [call] = await withSignal([search], open(findCause), stop.signal);
    expect(findCause).toHaveBeenCalledWith(stop.signal);
    expect(call).toMatchObject({
      id: 'f',
      title: 'askAi.read.buildCause {"name":"Tray"}',
      preview: formatFindBuildCause(culprit),
      data: culprit,
      unavailable: false,
    });
  });

  it('has no design outside the bin designer, and gives up on a search that fails or stops', async () => {
    const [none] = await prepareCalls([search], t);
    expect(none).toMatchObject({
      title: 'askAi.read.noDesign',
      data: { outcome: 'noDesign' },
      unavailable: false,
    });
    const stopped = open(() => Promise.reject(new Error('The reader stopped the search.')));
    expect((await prepareCalls([search], t, { openDesign: stopped }))[0]).toMatchObject({
      unavailable: true,
    });
    const findCause = vi.fn(() => Promise.resolve(culprit));
    const odd = await prepareCalls([{ ...search, input: { design: 'x' } }], t, {
      openDesign: open(findCause),
    });
    expect(odd[0]).toMatchObject({ unavailable: true });
    expect(findCause).not.toHaveBeenCalled();
  });
});

describe('the preview picture', () => {
  const look = { id: 'p', name: 'see_preview', input: {} };

  const shown: PreviewShot = {
    data: { outcome: 'shown', design: 'Tray', sha256: 'a'.repeat(64), width: 800, height: 500 },
    picture: '/9j/AAAA',
  };
  const open = (seePreview: OpenDesign['seePreview']) => (): OpenDesign => ({
    id: null,
    name: 'Tray',
    seePreview,
  });

  it('asks the designer for the named view that the call gives', async () => {
    const take = vi.fn((_view?: PreviewView) => Promise.resolve(shown));
    await prepareCalls([{ ...look, input: { view: 'underside' } }], t, { openDesign: open(take) });
    await prepareCalls([look], t, { openDesign: open(take) });
    expect(take.mock.calls).toEqual([['underside'], [undefined]]);
  });

  it('takes the picture, and shows the reader the picture and the text that go to the model', async () => {
    const [call] = await prepareCalls([look], t, {
      openDesign: open(() => Promise.resolve(shown)),
    });
    expect(call).toEqual({
      id: 'p',
      title: 'askAi.read.previewPicture {"name":"Tray"}',
      preview: formatSeePreview(shown.data, true),
      data: shown.data,
      unavailable: false,
      picture: '/9j/AAAA',
    });
  });

  it('sends no picture where none shows, and none for a call that takes input', async () => {
    const [none] = await prepareCalls([look], t);
    expect(none).toMatchObject({ title: 'askAi.read.noPreview', data: { outcome: 'noDesign' } });
    expect(none).not.toHaveProperty('picture');
    const hidden: PreviewShot = { data: { outcome: 'notShown' }, picture: '/9j/AAAA' };
    const [blank] = await prepareCalls([look], t, {
      openDesign: open(() => Promise.resolve(hidden)),
    });
    expect(blank).toMatchObject({ data: { outcome: 'notShown' }, unavailable: false });
    expect(blank).not.toHaveProperty('picture');
    const take = vi.fn(() => Promise.resolve(shown));
    const [odd] = await prepareCalls([{ ...look, input: { view: 'back' } }], t, {
      openDesign: open(take),
    });
    expect(odd).toMatchObject({ unavailable: true });
    expect(take).not.toHaveBeenCalled();
    const failed = open(() => Promise.reject(new Error('lost context')));
    expect((await prepareCalls([look], t, { openDesign: failed }))[0]).toMatchObject({
      unavailable: true,
    });
  });
});

describe('the photo of the chat, seen again', () => {
  // The page keeps the picture of each photo, so each test has a photo of its own.
  let photo = { data: '/9j/', width: 1568, height: 1176 };
  const look = (input: unknown = {}, sent: typeof photo | null = photo) =>
    prepareCalls([{ id: 'l', name: 'see_photo', input }], t, { photo: () => sent });
  const file = new Blob(['photo'], { type: 'image/jpeg' });

  beforeEach(() => {
    photo = { ...photo };
    vi.mocked(originalOf).mockReturnValue(file);
    vi.mocked(downscalePhoto)
      .mockReset()
      .mockResolvedValue(
        ok({
          bytes: new Uint8Array([255, 216, 255]),
          size: 3,
          sha256: 'b'.repeat(64),
          width: 1024,
          height: 768,
          quality: 0.9,
        })
      );
  });

  it('sends the newest photo at the size of a picture, with no question to the reader', async () => {
    const [call] = await look();
    const data = { outcome: 'shown', sha256: 'b'.repeat(64), width: 1024, height: 768 };
    expect(call).toEqual({
      id: 'l',
      title: '',
      preview: null,
      data,
      unavailable: false,
      settled: data,
      picture: '/9j/',
    });
    expect(downscalePhoto).toHaveBeenCalledWith(file, {
      maxEdge: PICTURE_MAX_EDGE_PX,
      maxBytes: PICTURE_MAX_BYTES,
    });
  });

  it('says so when the page holds no photo, and sends no picture', async () => {
    const [call] = await look({}, null);
    expect(call).toMatchObject({ settled: { outcome: 'noPhoto' }, unavailable: false });
    expect(call).not.toHaveProperty('picture');
  });

  it('fails with no question to the reader for a call that takes input, and when the browser cannot make the picture', async () => {
    const failed = { settled: { outcome: 'failed' }, unavailable: false };
    expect((await look({ zoom: 2 }))[0]).toMatchObject(failed);
    vi.mocked(downscalePhoto).mockResolvedValue(err({ code: 'UNREADABLE' }));
    expect((await look())[0]).toMatchObject(failed);
    vi.mocked(downscalePhoto).mockRejectedValue(new Error('decoder'));
    expect((await look())[0]).toMatchObject(failed);
    vi.mocked(originalOf).mockReturnValue(undefined);
    expect((await look())[0]).toMatchObject(failed);
  });

  it.each<[string, () => void]>([
    ['is gone', () => vi.mocked(originalOf).mockReturnValue(undefined)],
    [
      'does not open',
      () => vi.mocked(downscalePhoto).mockResolvedValueOnce(err({ code: 'UNREADABLE' })),
    ],
    [
      'stops the decoder',
      () => vi.mocked(downscalePhoto).mockRejectedValueOnce(new Error('decoder')),
    ],
  ])('shows the photo as sent when the picked file %s', async (_what, lose) => {
    lose();
    expect((await look())[0]).toMatchObject({ settled: { outcome: 'shown' }, picture: '/9j/' });
    const sent = vi.mocked(downscalePhoto).mock.lastCall?.[0];
    expect(sent).not.toBe(file);
    expect(new Uint8Array((await sent?.arrayBuffer()) ?? [])).toEqual(
      new Uint8Array([255, 216, 255])
    );
  });

  it('makes the picture of a photo once, and again only after it failed', async () => {
    vi.mocked(downscalePhoto)
      .mockRejectedValueOnce(new Error('memory'))
      .mockRejectedValueOnce(new Error('memory'));
    await look();
    const [first] = await look();
    const [second] = await look();
    expect(first).toMatchObject({ settled: { outcome: 'shown' }, picture: '/9j/' });
    expect(second).toEqual(first);
    expect(downscalePhoto).toHaveBeenCalledTimes(3);
    await look({}, { ...photo });
    expect(downscalePhoto).toHaveBeenCalledTimes(4);
  });
});

describe('the layout picture', () => {
  const look = { id: 'g', name: 'see_layout', input: {} };
  const shown: LayoutShot = {
    data: {
      outcome: 'shown',
      layout: 'Kitchen drawer',
      lowerBins: false,
      proposed: true,
      sha256: 'a'.repeat(64),
      width: 900,
      height: 600,
    },
    picture: '/9j/AAAA',
  };
  const grid = (seeLayout: (signal?: AbortSignal) => Promise<LayoutShot>, signal?: AbortSignal) =>
    prepareCalls([look], t, { signal, seeLayout });

  it('takes the picture from the layout editor, and shows the reader the picture and the text that go to the model', async () => {
    const [call] = await grid(() => Promise.resolve(shown));
    expect(call).toEqual({
      id: 'g',
      title: 'askAi.read.layoutPicture {"name":"Kitchen drawer"}',
      preview: formatSeeLayout(shown.data, true),
      data: shown.data,
      unavailable: false,
      picture: '/9j/AAAA',
    });
  });

  it('sends no picture outside the layout editor, where none shows, or for a call that takes input', async () => {
    const [none] = await prepareCalls([look], t);
    expect(none).toMatchObject({
      title: 'askAi.read.noLayoutPicture',
      data: { outcome: 'noLayout' },
    });
    expect(none).not.toHaveProperty('picture');
    const [hidden] = await grid(() =>
      Promise.resolve({ data: { outcome: 'tooLarge' }, picture: '/9j/AAAA' })
    );
    expect(hidden).toMatchObject({ data: { outcome: 'tooLarge' }, unavailable: false });
    expect(hidden).not.toHaveProperty('picture');
    const take = vi.fn(() => Promise.resolve(shown));
    const [odd] = await prepareCalls([{ ...look, input: { zoom: 2 } }], t, { seeLayout: take });
    expect(odd).toMatchObject({ unavailable: true });
    expect(take).not.toHaveBeenCalled();
    const [failed] = await grid(() => Promise.reject(new Error('tainted')));
    expect(failed).toMatchObject({ unavailable: true });
  });

  it('gives the capture the signal that Stop aborts', async () => {
    const stop = new AbortController();
    const take = vi.fn((_signal?: AbortSignal) => Promise.resolve(shown));
    await grid(take, stop.signal);
    expect(take).toHaveBeenCalledWith(stop.signal);
  });
});

describe('a tool that throws', () => {
  const error = new Error('broken');
  const boom = (): never => {
    throw error;
  };
  const reported = (tool: string) => [error, { source: 'ask_ai_prepare_change', tool }];
  const openTray = (): OpenDesign => ({
    id: null,
    name: 'Tray',
    params: { width: 1, depth: 1, height: 6 },
  });

  /** The parts of the screen that a call can reach, by name. */
  interface Screen {
    readonly design?: () => OpenDesign | null;
    readonly change?: () => Promise<never>;
    readonly check?: () => Promise<LayoutChangeCheck | undefined>;
    readonly seeLayout?: () => Promise<LayoutShot>;
  }
  const prepare = (
    calls: readonly BrowserCall[],
    { design = openTray, change, check, seeLayout }: Screen = {},
    signal?: AbortSignal
  ) =>
    prepareCalls(calls, t, {
      openDesign: design,
      prepareChange: change,
      loadLayoutCheck: check,
      signal,
      seeLayout,
    });

  describe.each([
    ['propose_changes', () => vi.mocked(prepareChanges), proposeChangesData, { change: null }],
    [
      'propose_appearance_changes',
      () => vi.mocked(prepareAppearanceCall),
      proposeAppearanceChangesData,
      { path: null },
    ],
    [
      'propose_baseplate_changes',
      () => vi.mocked(prepareBaseplateCall),
      proposeBaseplateChangesData,
      { path: null },
    ],
    ['rename_item', () => vi.mocked(prepareRenameCall), renameItemData, {}],
    ['manage_item', () => vi.mocked(prepareManageCall), manageItemData, {}],
    ['create_bin_designs', () => vi.mocked(prepareBinDesignsCall), createBinDesignsData, {}],
    ['send_report', () => vi.mocked(prepareReportCall), sendReportData, {}],
  ] as const)('%s', (name, preparer, schema, extra) => {
    const change = { id: 'c', name, input: addAt(3) };

    it('goes back as a refusal, and the read beside it still answers', async () => {
      preparer().mockImplementationOnce(boom);
      const [refused, read] = await prepare([
        change,
        { id: 'd', name: 'read_my_design', input: {} },
      ]);
      expect(refused).toEqual({
        id: 'c',
        kind: 'change',
        title: 'Add M3',
        preview: null,
        data: null,
        unavailable: false,
        settled: { outcome: 'refused', ...extra, reason: PREPARE_FAILED_GENERAL },
      });
      expect(schema.safeParse(refused.settled).success).toBe(true);
      expect(read).toMatchObject({ id: 'd', unavailable: false, data: { design: { open: true } } });
      expect(captured.mock.calls).toEqual([reported(name)]);
    });

    it('reports nothing when it stops because the reader stopped the answer', async () => {
      const stop = new AbortController();
      preparer().mockImplementationOnce(() => {
        stop.abort();
        return boom();
      });
      await prepare([change], {}, stop.signal);
      expect(captured).not.toHaveBeenCalled();
    });
  });

  // Each case calls `fails` in the work of its tool, so one list also covers the reader's Stop.
  const quiet: [
    what: string,
    name: string,
    input: unknown,
    expected: Record<string, unknown>,
    screen: (fails: () => never) => Screen,
  ][] = [
    [
      'an export',
      'open_export',
      { kind: 'design' },
      { unavailable: true, data: { tool: 'export', export: null } },
      (fails) => ({ change: async () => fails() }),
    ],
    [
      'a copy of settings',
      'open_copy_settings',
      { toIds: ['a'] },
      { unavailable: true, data: { tool: 'copySettings', copy: null } },
      (fails) => ({ change: async () => fails() }),
    ],
    [
      'the read of a photo',
      'read_photo_outlines',
      {},
      { unavailable: true, data: null },
      (fails) => {
        vi.mocked(readPhotoOutlines).mockImplementationOnce(fails);
        return {};
      },
    ],
    [
      'the search for the cause of a failed build',
      'find_build_cause',
      {},
      { unavailable: true, data: null },
      (fails) => ({ design: () => ({ ...openTray(), findCause: async () => fails() }) }),
    ],
    [
      'the picture of the preview',
      'see_preview',
      {},
      { unavailable: true, data: null },
      (fails) => ({ design: () => ({ ...openTray(), seePreview: async () => fails() }) }),
    ],
    [
      'the picture of the layout',
      'see_layout',
      {},
      { unavailable: true, data: null },
      (fails) => ({ seeLayout: async () => fails() }),
    ],
    [
      'a read of the saved data',
      'read_my_layout',
      {},
      { unavailable: true, data: null },
      (fails) => {
        vi.mocked(runReaderTool).mockImplementationOnce(fails);
        return {};
      },
    ],
    [
      'the names of the linked designs',
      'propose_changes',
      { summary: 'Link', ops: [{ op: 'updateBin', bin: { id: 'a' }, set: { design: 'tray' } }] },
      { kind: 'change', unavailable: false, data: expect.not.objectContaining({ designs: {} }) },
      (fails) => {
        registerDesignStorePort({
          listDesignSummaries: async () => fails(),
        } as unknown as DesignStorePort);
        registerLinkedSlantResolver(() => ({ width: 2, depth: 2, height: 3 }));
        return {};
      },
    ],
    [
      'the load of the layout checks',
      'propose_changes',
      addAt(3),
      { kind: 'change', unavailable: false, data: expect.objectContaining({ checksFailed: true }) },
      (fails) => ({ check: async () => fails() }),
    ],
    [
      'a layout check',
      'propose_changes',
      addAt(3),
      { kind: 'change', unavailable: false, data: expect.objectContaining({ checksFailed: true }) },
      (fails) => ({ check: () => Promise.resolve(fails) }),
    ],
  ];

  describe.each(quiet)('%s', (_what, name, input, expected, screen) => {
    afterEach(() => {
      resetDesignStorePort();
      registerLinkedSlantResolver(null);
    });

    it('is reported once, and gives what it gave before', async () => {
      const [call] = await prepare([{ id: 'c', name, input }], screen(boom));
      expect(call).toMatchObject(expected);
      expect(call).not.toHaveProperty('settled');
      expect(captured.mock.calls).toEqual([reported(name)]);
    });

    it('is not reported after the reader stopped the answer', async () => {
      const stop = new AbortController();
      const stopped = vi.fn((): never => {
        stop.abort();
        return boom();
      });
      await prepare([{ id: 'c', name, input }], screen(stopped), stop.signal);
      expect(stopped).toHaveBeenCalledTimes(1);
      expect(captured).not.toHaveBeenCalled();
    });
  });

  it('says that the checks failed, with no second report, when the tool could not load them', async () => {
    const [call] = await prepare([{ id: 'c', name: 'propose_changes', input: addAt(3) }], {
      check: () => Promise.resolve(undefined),
    });
    expect(call.data).toMatchObject({ checksFailed: true });
    expect(captured).not.toHaveBeenCalled();
  });

  it('reports a layout check that throws at Apply only', async () => {
    const check = vi.fn<LayoutChangeCheck>(() => ({ findings: [] }));
    const [call] = await prepare([{ id: 'c', name: 'propose_changes', input: addAt(3) }], {
      check: () => Promise.resolve(check),
    });
    expect(captured).not.toHaveBeenCalled();
    check.mockImplementation(boom);
    const mutations = { applyChangeSet: () => ok({ refs: {} }) } as unknown as Mutations;
    expect(await applyChange(call, mutations)).toMatchObject({ checksFailed: true });
    expect(captured.mock.calls).toEqual([reported('propose_changes')]);
  });
});
