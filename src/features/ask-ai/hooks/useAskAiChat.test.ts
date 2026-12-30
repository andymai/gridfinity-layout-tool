import { useLayoutEffect } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { Exchange, PreparedCall } from '@/agent/client/session';
import { isDecided, resultOf } from '@/agent/client/exchange';
import type { AppliedBuild } from '@/agent/contract/designScreen';
import { PREPARE_FAILED } from '@/agent/contract/prepareFailure';
import { commandBus } from '@/core/cqrs';
import { createCqrsMutations } from '@/core/cqrs/integration/mutationsAdapter';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { useLayoutStore, useLibraryStore, useSettingsStore } from '@/core/store';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { ok } from '@/core/result';
import { baseplateDesignId, designId, layoutId } from '@/core/types';
import { trackEvent } from '@/shared/analytics/posthog/trackEvent';
import {
  createTestBin,
  createTestLayout,
  createTestLibrary,
  resetAllStores,
  expectOk,
} from '@/test/testUtils';
import type { ChatBridge, ChatSnapshot, ReportDelivery } from '../utils/askAiChat';
import type * as AskAiChat from '../utils/askAiChat';
import { createLayoutEntry } from '@/core/storage';
import { changeOwnerOf, registerBinDesignMaker, registerItemManager } from '../adapter';
import { useApplyReport } from '../store/applyReport';
import { undoStepOf, useAskAiDecisions } from '../store/askAiDecisions';
import { useAskAiPrefs } from '../store/askAiPrefs';
import { readPhotoOutlines } from '../utils/photoTrace';
import { useChatBridge } from './useAskAiChat';

const held = vi.hoisted(() => ({
  bridge: null as unknown,
  chat: null as unknown,
  gone: new Map<unknown, AbortController>(),
  sendReport: vi.fn<() => Promise<ReportDelivery>>(),
}));
// One signal for each photo, as the chat gives for a photo that it holds.
const goneFor = (photo: unknown): AbortSignal => {
  const leaves = held.gone.get(photo) ?? new AbortController();
  held.gone.set(photo, leaves);
  return leaves.signal;
};
const leave = (photo: unknown): void => held.gone.get(photo)?.abort();

vi.mock('../utils/askAiChat', async (original) => {
  const actual = await original<typeof AskAiChat>();
  return {
    ...actual,
    setChatBridge: (bridge: unknown) => {
      held.bridge = bridge;
    },
    chatSnapshot: () => (held.chat as ChatSnapshot | null) ?? actual.chatSnapshot(),
    photoGone: (photo: unknown) => goneFor(photo),
    sendReport: held.sendReport,
  };
});
vi.mock('../utils/photoTrace', () => ({
  readPhotoOutlines: vi.fn(() => Promise.resolve({ photo: null, missing: 'noTool' })),
}));

vi.mock('@/shared/analytics/posthog/trackEvent', () => ({
  trackEvent: vi.fn(),
  getDeviceType: () => 'desktop',
}));

const live = new AbortController().signal;

const addBin: PreparedCall = {
  id: 'toolu_add',
  kind: 'change',
  title: 'Add a bin',
  preview: null,
  data: {
    input: {
      summary: 'Add a bin',
      ops: [{ op: 'addBin', layer: { id: 'layer1' }, x: 0, y: 0, width: 1, depth: 1, height: 3 }],
    },
    layoutId: 'desk',
  },
  unavailable: false,
};

beforeEach(() => {
  resetAllStores();
  held.chat = null;
  useAskAiDecisions.setState({ decisions: {} });
  useLayoutStore.setState({ layout: createTestLayout(), activeLayoutId: layoutId('desk') });
});

const managed = async (id: string, input: unknown): Promise<unknown> => {
  renderHook(() => useChatBridge({ place: () => 'app/layout', openDesign: () => null }));
  const bridge = held.bridge as ChatBridge;
  const [card] = await bridge.prepareCalls([{ id, name: 'manage_item', input }], live);
  return bridge.apply(card, live);
};

describe('the chat bridge', () => {
  it('is there as soon as the panel is on screen', () => {
    held.bridge = null;
    let atCommit: unknown = null;
    renderHook(() => {
      useChatBridge();
      useLayoutEffect(() => {
        atCommit = held.bridge;
      }, []);
    });
    expect(atCommit).not.toBeNull();
  });

  it('reports an Apply that threw, but not one that the reader ended', async () => {
    renderHook(() => useChatBridge());
    const { apply } = held.bridge as ChatBridge;
    const design = { ...addBin, data: { tool: 'design', input: {} } };
    useApplyReport.setState({ report: null });
    await expect(apply(design, AbortSignal.abort())).rejects.toThrow();
    expect(useApplyReport.getState().report).toBeNull();
    await expect(apply(design, live)).rejects.toThrow('The bin designer is not open.');
    expect(useApplyReport.getState().report).toMatchObject({ type: 'error', undoes: false });
  });

  describe('with a card that makes designs', () => {
    const applied = async (afterLinks: () => void): Promise<void> => {
      registerBinDesignMaker(() =>
        Promise.resolve({
          plan: () => ({
            designs: [{ width: 1, depth: 1, height: 3, bins: 1 }],
            left: 0,
            key: 'plan',
          }),
          create: async ({ updateBin }, _nameEdge, options) => {
            const [bin] = useLayoutStore.getState().layout.bins;
            updateBin(bin.id, { linkedDesignId: designId('plain') });
            options?.onLinked?.();
            await Promise.resolve();
            afterLinks();
            return { kind: 'linked', designs: 1, bins: 1, left: 0 };
          },
        })
      );
      useLayoutStore.setState({ layout: createTestLayout({ bins: [createTestBin()] }) });
      renderHook(() => useChatBridge({ place: () => 'app/layout', openDesign: () => null }));
      const bridge = held.bridge as ChatBridge;
      const call = { id: 'toolu_designs', name: 'create_bin_designs', input: {} };
      const [card] = await bridge.prepareCalls([call], live);
      const result = await bridge.apply(card, live);
      registerBinDesignMaker(null);
      expect(result).toMatchObject({ outcome: 'applied', bins: 1 });
    };

    it('links the bins, with a row whose Undo removes the links', async () => {
      await applied(() => {});
      expect(useAskAiDecisions.getState().decisions.toolu_designs).toEqual({
        outcome: 'applied',
        summary: 'Create the missing designs',
      });
      expect(undoStepOf('toolu_designs')).toBe(useHistoryStore.getState().past.at(-1)?.step);
    });

    it('does not take an edit made during the cleanup for its Undo step', async () => {
      await applied(() => {
        const [bin] = useLayoutStore.getState().layout.bins;
        createCqrsMutations(commandBus).updateBin(bin.id, { label: 'Screws' });
      });
      const [links, edit] = useHistoryStore.getState().past.slice(-2);
      expect(edit.layout.bins[0].linkedDesignId).toBe('plain');
      expect(undoStepOf('toolu_designs')).toBe(links.step);
    });
  });

  it('sends a report only at Apply, with a row that holds its text', async () => {
    useSettingsStore.setState(({ settings }) => ({
      settings: { ...settings, analyticsEnabled: true },
    }));
    held.sendReport.mockResolvedValue('sent');
    useAskAiPrefs.setState({ appliedOnce: false });
    renderHook(() => useChatBridge({ place: () => 'app/layout', openDesign: () => null }));
    const bridge = held.bridge as ChatBridge;
    const input = { kind: 'request', text: 'Mark a bin as printed.' };
    const [card] = await bridge.prepareCalls([{ id: 'toolu_r', name: 'send_report', input }], live);
    expect(held.sendReport).not.toHaveBeenCalled();
    expect(bridge.declinedLabel(card)).toBe('Not sent');
    await expect(bridge.apply(card, live)).resolves.toEqual({ outcome: 'sent' });
    expect(held.sendReport).toHaveBeenCalledWith('toolu_r', input, live);
    expect(useAskAiDecisions.getState().decisions.toolu_r).toEqual({
      outcome: 'applied',
      summary: input.text,
      tool: 'report',
    });
    expect(useAskAiPrefs.getState().appliedOnce).toBe(false);
  });

  it('leaves a row that says so when a report did not arrive', async () => {
    useSettingsStore.setState(({ settings }) => ({
      settings: { ...settings, analyticsEnabled: true },
    }));
    held.sendReport.mockResolvedValueOnce('refused').mockResolvedValueOnce('unconfirmed');
    renderHook(() => useChatBridge({ place: () => 'app/layout', openDesign: () => null }));
    const bridge = held.bridge as ChatBridge;
    const input = { kind: 'problem', text: 'The export has no bins.' };
    const [card] = await bridge.prepareCalls([{ id: 'toolu_l', name: 'send_report', input }], live);
    await expect(bridge.apply(card, live)).resolves.toMatchObject({ outcome: 'refused' });
    const row = { outcome: 'declined', summary: input.text, tool: 'report' };
    expect(useAskAiDecisions.getState().decisions.toolu_l).toEqual(row);
    await expect(bridge.apply({ ...card, id: 'toolu_m' }, live)).resolves.toEqual({
      outcome: 'unconfirmed',
    });
    expect(useAskAiDecisions.getState().decisions.toolu_m).toEqual({ ...row, unconfirmed: true });
  });

  it('starts a new layout as the app does, with a row that has no Undo', async () => {
    useLibraryStore.setState({ library: createTestLibrary(layoutId('desk')) });
    const before = useLibraryStore.getState().library.entries.length;
    const data = await managed('toolu_new', { action: 'new', kind: 'layout', name: 'Junk drawer' });
    expect(data).toMatchObject({ outcome: 'applied', name: 'Junk drawer', created: true });
    const { activeLayoutId, layout } = useLayoutStore.getState();
    expect(activeLayoutId).toBe((data as { id: string }).id);
    expect(layout).toMatchObject({ name: 'Junk drawer', bins: [] });
    expect(useLibraryStore.getState().library.entries).toHaveLength(before + 1);
    expect(useAskAiDecisions.getState().decisions.toolu_new).toMatchObject({
      created: true,
      tool: 'items',
    });
    expect(undoStepOf('toolu_new')).toBeUndefined();
  });

  it('deletes a saved layout with a row whose own Undo puts it back', async () => {
    const { layout } = useLayoutStore.getState();
    const library = { ...createTestLibrary(layoutId('desk')), entries: [] };
    const desk = expectOk(await createLayoutEntry(layout, library, { activate: true }));
    const shed = expectOk(await createLayoutEntry({ ...layout, name: 'Shed' }, desk.library));
    useLibraryStore.setState({ library: shed.library });
    useLayoutStore.setState({ activeLayoutId: layoutId(desk.layoutId) });
    const input = { action: 'delete', kind: 'layout', id: shed.layoutId };
    const kept = (): boolean =>
      useLibraryStore.getState().library.entries.some(({ id }) => id === shed.layoutId);
    expect(await managed('toolu_del', input)).toMatchObject({ outcome: 'applied', name: 'Shed' });
    expect(kept()).toBe(false);
    expect(useAskAiDecisions.getState().decisions.toolu_del).toEqual({
      outcome: 'applied',
      summary: 'Delete “Shed”',
      tool: 'delete',
    });
    expect(undoStepOf('toolu_del')).toBeUndefined();
    expect(await changeOwnerOf('delete')?.undo('toolu_del')).toBe(true);
    expect(kept()).toBe(true);
  });

  it('keeps the undo step of a change of baseplate', async () => {
    const unused = () => Promise.reject(new Error('not used'));
    registerItemManager(() =>
      Promise.resolve({
        baseplates: () => [{ id: 'thin', name: 'Thin' }],
        baseplateUse: () => Promise.resolve({ shared: false, stashed: 0 }),
        settleDesign: () => Promise.resolve('settled' as const),
        duplicateDesign: unused,
        duplicateBaseplate: unused,
        openDesign: unused,
        heldDesign: () => null,
        deletableDesigns: unused,
        deleteDesign: unused,
        chooseBaseplate: (id, mutations) => {
          mutations.setActiveBaseplate(baseplateDesignId(id), DEFAULT_BASEPLATE_PARAMS);
          return Promise.resolve(ok({ id, name: 'Thin' }));
        },
      })
    );
    const data = await managed('toolu_plate', { action: 'open', kind: 'baseplate', id: 'thin' });
    registerItemManager(null);
    expect(data).toMatchObject({ outcome: 'applied', kind: 'baseplate' });
    expect(useLayoutStore.getState().layout.activeBaseplateId).toBe('thin');
    expect(undoStepOf('toolu_plate')).toBeDefined();
    useHistoryStore.getState().undo();
    expect(useLayoutStore.getState().layout.activeBaseplateId ?? null).toBeNull();
  });

  it('reads the open design with the part that the question was asked at', async () => {
    const openDesign = vi.fn(() => null);
    renderHook(() => useChatBridge({ place: () => 'app/designer', openDesign }));
    const askedAt = { session: 1, key: 'cutout:a' };
    held.chat = { earlier: [], exchanges: [{ askedAt, steps: [] }] };
    const calls = [{ id: 'toolu_pockets', name: 'read_my_cutouts', input: {} }];
    await (held.bridge as ChatBridge).prepareCalls(calls, live);
    expect(openDesign).toHaveBeenLastCalledWith(askedAt);
  });

  it('reads the baseplate with the part that the question was asked at', async () => {
    const baseplateScreen = vi.fn(() => null);
    renderHook(() =>
      useChatBridge({ place: () => 'app/baseplate', openDesign: () => null, baseplateScreen })
    );
    const askedAt = { session: 0, key: 'piece:A2' };
    held.chat = { earlier: [], exchanges: [{ askedAt, steps: [] }] };
    useLayoutStore.setState({ activeLayoutId: layoutId('desk') });
    const calls = [{ id: 'toolu_plate', name: 'read_my_baseplate', input: {} }];
    await (held.bridge as ChatBridge).prepareCalls(calls, live);
    expect(baseplateScreen).toHaveBeenLastCalledWith(askedAt);
  });

  it('counts a change that applies and goes back through an Undo outside its row', async () => {
    vi.mocked(trackEvent).mockClear();
    renderHook(() => useChatBridge({ place: () => 'app/layout', openDesign: () => null }));
    const bridge = held.bridge as ChatBridge;
    const { input } = addBin.data as { input: unknown };
    const calls = [{ id: 'toolu_counted', name: 'propose_changes', input }];
    const [card] = await bridge.prepareCalls(calls, live);
    const data = await bridge.apply(card, live);
    bridge.answered?.([card], [{ callId: card.id, status: 'shared', data }]);
    useHistoryStore.getState().undo();
    const outcomes = vi
      .mocked(trackEvent)
      .mock.calls.flatMap(([name, props]) => (name === 'ask_ai_change' ? [props?.outcome] : []));
    expect(outcomes).toEqual(['applied', 'undone']);
  });

  it('ends the grid preview of a layout change before Apply writes it', async () => {
    const binsAtClear: number[] = [];
    const adapter = {
      place: () => 'app/layout',
      openDesign: () => null,
      clearPreview: vi.fn(() => {
        binsAtClear.push(useLayoutStore.getState().layout.bins.length);
      }),
    };
    renderHook(() => useChatBridge(adapter));
    const result = await (held.bridge as ChatBridge).apply(addBin, live);
    expect(result).toMatchObject({ outcome: 'applied' });
    expect(useLayoutStore.getState().layout.bins).toHaveLength(1);
    expect(binsAtClear).toEqual([0]);
    expect(useAskAiDecisions.getState().decisions.toolu_add).toMatchObject({ outcome: 'applied' });
  });

  it('leaves no row for a change that the app refused before its card', async () => {
    renderHook(() => useChatBridge({ place: () => 'app/layout', openDesign: () => null }));
    const bridge = held.bridge as ChatBridge;
    const input = { summary: 'Add a bin', ops: [{ op: 'addBin', layer: { id: 'gone' } }] };
    const calls = [{ id: 'toolu_early', name: 'propose_changes', input }];
    const [card] = await bridge.prepareCalls(calls, live);
    expect(isDecided(card)).toBe(true);
    await expect(resultOf(card, {}, bridge, live)).resolves.toMatchObject({
      status: 'shared',
      data: { outcome: 'refused' },
    });
    expect(useAskAiDecisions.getState().decisions).toEqual({});
  });

  it('forgets a refusal at Apply when the card comes back, so the tool shows the change again', async () => {
    renderHook(() => useChatBridge({ place: () => 'app/layout', openDesign: () => null }));
    const bridge = held.bridge as ChatBridge;
    const { input } = addBin.data as { input: unknown };
    const calls = [{ id: 'toolu_again', name: 'propose_changes', input }];
    const [card] = await bridge.prepareCalls(calls, live);
    useLayoutStore.setState({ activeLayoutId: layoutId('other') });
    await expect(bridge.apply(card, live)).resolves.toMatchObject({ outcome: 'refused' });
    const rows = () => useAskAiDecisions.getState().decisions;
    expect(rows().toolu_again).toEqual({ outcome: 'declined', summary: 'Add a bin' });
    useLayoutStore.setState({ activeLayoutId: layoutId('desk') });
    const [again] = await bridge.prepareCalls(calls, live);
    expect(isDecided(again)).toBe(false);
    expect(rows()).toEqual({});
  });

  it('gives a change set that alters nothing no Undo, not the one of the edit before it', async () => {
    renderHook(() => useChatBridge({ place: () => 'app/layout', openDesign: () => null }));
    const bridge = held.bridge as ChatBridge;
    const { layout } = useLayoutStore.getState();
    await bridge.apply(addBin, live);
    const added = useHistoryStore.getState().past.at(-1);
    expect(added?.layout).toEqual(layout);
    expect(undoStepOf('toolu_add')).toBe(added?.step);

    const { width, depth } = layout.drawer;
    const result = await bridge.apply(
      {
        ...addBin,
        id: 'toolu_same',
        data: {
          input: { summary: 'Same size', ops: [{ op: 'setGridSize', width, depth }] },
          layoutId: 'desk',
        },
      },
      live
    );

    expect(result).toMatchObject({ outcome: 'applied' });
    expect(undoStepOf('toolu_same')).toBeUndefined();
  });

  it('keeps the settings of an applied design change for its Applied row', async () => {
    const taller: PreparedCall = {
      id: 'toolu_tall',
      kind: 'change',
      title: 'Taller',
      preview: null,
      data: {
        tool: 'design',
        input: {},
        target: 'open',
        designId: 'x',
        name: null,
        changes: [{ path: 'height', from: 3, to: 6 }],
        plan: null,
      },
      unavailable: false,
    };
    const adapter = {
      place: () => 'app/designer',
      openDesign: () => null,
      applyChange: vi.fn(() => Promise.resolve({ outcome: 'applied' })),
    };
    renderHook(() => useChatBridge(adapter));
    await (held.bridge as ChatBridge).apply(taller, live);
    expect(useAskAiDecisions.getState().decisions.toolu_tall?.rows).toMatchObject({
      tool: 'designer',
      groups: [{ rows: [{ path: 'height', label: 'Height', from: '3', to: '6' }] }],
    });
  });

  it('records an applied design change before its result waits for the build', async () => {
    const taller = { ...addBin, id: 'toolu_built', data: { tool: 'design', input: {} } };
    let built: (build: AppliedBuild) => void = () => undefined;
    const appliedBuild = vi.fn(
      (_call: PreparedCall, _signal: AbortSignal) =>
        new Promise<AppliedBuild>((resolve) => {
          built = resolve;
        })
    );
    const adapter = {
      place: () => 'app/designer',
      openDesign: () => null,
      applyChange: vi.fn(() =>
        Promise.resolve({ outcome: 'applied', created: false, resized: 0, unlinked: 0 })
      ),
      appliedBuild,
    };
    renderHook(() => useChatBridge(adapter));
    const stop = new AbortController();
    const result = (held.bridge as ChatBridge).apply(taller, stop.signal);
    await vi.waitFor(() => expect(appliedBuild).toHaveBeenCalled());
    expect(appliedBuild.mock.calls[0][1]).toBe(stop.signal);
    expect(useAskAiDecisions.getState().decisions.toolu_built).toMatchObject({
      outcome: 'applied',
    });
    const build: AppliedBuild = { state: 'built', failure: null, warnings: [], moreWarnings: 0 };
    built(build);
    await expect(result).resolves.toEqual({
      outcome: 'applied',
      created: false,
      resized: 0,
      unlinked: 0,
      build,
    });
  });

  it('waits for no build after a design change that did not apply', async () => {
    const appliedBuild = vi.fn();
    const refused = { outcome: 'refused', path: null, reason: 'No.' };
    const adapter = {
      place: () => 'app/designer',
      openDesign: () => null,
      applyChange: vi.fn(() => Promise.resolve(refused)),
      appliedBuild,
    };
    renderHook(() => useChatBridge(adapter));
    const call = { ...addBin, id: 'toolu_no', data: { tool: 'design', input: {} } };
    await expect((held.bridge as ChatBridge).apply(call, live)).resolves.toEqual(refused);
    expect(appliedBuild).not.toHaveBeenCalled();
  });

  it('writes nothing when Stop comes while the tool loads', async () => {
    const stop = new AbortController();
    const applyChange = vi.fn();
    const adapter = {
      place: () => 'app/designer',
      openDesign: () => null,
      ready: () => Promise.resolve(stop.abort()),
      applyChange,
    };
    renderHook(() => useChatBridge(adapter));
    for (const tool of ['design', 'export', 'baseplate']) {
      const call = { ...addBin, id: `toolu_${tool}`, data: { tool, input: {} } };
      await expect((held.bridge as ChatBridge).apply(call, stop.signal)).rejects.toThrow();
    }
    expect(applyChange).not.toHaveBeenCalled();
    expect(useAskAiDecisions.getState().decisions.toolu_baseplate).toBeUndefined();
  });

  it('opens the export window through the designer, with a row that marks no Apply', async () => {
    const opened = {
      outcome: 'opened',
      kind: 'design',
      name: 'Screw bin',
      format: 'stl',
      split: null,
    };
    useAskAiPrefs.setState({ appliedOnce: false });
    const appliedBuild = vi.fn();
    const adapter = {
      place: () => 'app/designer',
      openDesign: () => null,
      applyChange: vi.fn(() => Promise.resolve(opened)),
      appliedBuild,
    };
    renderHook(() => useChatBridge(adapter));
    const call = {
      ...addBin,
      id: 'toolu_export',
      title: 'Export Screw bin',
      data: { tool: 'export', input: {}, designId: 'x', session: 1, export: null },
    };
    await expect((held.bridge as ChatBridge).apply(call, live)).resolves.toEqual(opened);
    expect(adapter.applyChange).toHaveBeenCalledOnce();
    expect(adapter.applyChange).toHaveBeenCalledWith(call, expect.anything(), live);
    expect(appliedBuild).not.toHaveBeenCalled();
    expect(useAskAiDecisions.getState().decisions.toolu_export).toEqual({
      outcome: 'applied',
      summary: 'Export Screw bin',
      tool: 'export',
    });
    expect(useAskAiPrefs.getState().appliedOnce).toBe(false);
  });

  it('traces the newest photo that the chat holds, also one behind the divider', async () => {
    const photo = { data: '/9j/', width: 640, height: 480 };
    const older = { ...photo, width: 320 };
    const asked = (id: number, sent?: typeof photo): Exchange =>
      ({ id, photo: sent, steps: [] }) as unknown as Exchange;
    const chat = (earlier: Exchange[], exchanges: Exchange[]): unknown => ({ earlier, exchanges });
    const adapter = { place: () => 'app/designer/cutouts', openDesign: () => null };
    renderHook(() => useChatBridge(adapter));
    const read = () =>
      (held.bridge as ChatBridge).prepareCalls(
        [{ id: 'p', name: 'read_photo_outlines', input: {} }],
        new AbortController().signal
      );

    // The trace's signal joins its photo's departure with Stop's, so each trace
    // checks that it follows its own photo's departure, and no earlier photo's.
    const follows: (boolean | undefined)[] = [];
    vi.mocked(readPhotoOutlines).mockImplementation((sent, signal) => {
      const before = signal?.aborted;
      leave(sent);
      follows.push(signal === undefined ? undefined : before === false && signal.aborted);
      return Promise.resolve({ photo: null, missing: 'noTool' });
    });

    held.chat = chat([asked(1, older)], [asked(2, photo), asked(3)]);
    await read();
    held.chat = chat([asked(1, older)], [asked(2)]);
    await read();
    held.chat = chat([], [asked(1)]);
    await read();

    const calls = vi.mocked(readPhotoOutlines).mock.calls;
    expect(calls.map(([sent]) => sent)).toEqual([photo, older, null]);
    expect(follows).toEqual([true, true, undefined]);
    expect(calls[2][1]).toBeUndefined();
    vi.mocked(readPhotoOutlines).mockImplementation(() =>
      Promise.resolve({ photo: null, missing: 'noTool' })
    );
  });
});

describe('a change for a tool that is not on screen', () => {
  const layoutAdapter = { place: () => 'app/layout', openDesign: () => null };
  const design = {
    id: 'toolu_d',
    name: 'propose_design_changes',
    input: { summary: 'A bin', target: 'new' },
  };
  const card: PreparedCall = {
    id: 'toolu_d',
    kind: 'change',
    title: 'A bin',
    preview: null,
    data: { tool: 'design' },
    unavailable: false,
  };
  const prepare = (calls: Parameters<ChatBridge['prepareCalls']>[0]) =>
    (held.bridge as ChatBridge).prepareCalls(calls, new AbortController().signal);

  it('opens the bin designer for a new design from the layout editor, and prepares it there', async () => {
    const order: string[] = [];
    const designer = {
      place: () => 'app/designer',
      openDesign: () => null,
      prepareChange: vi.fn(() => {
        order.push('prepare');
        return Promise.resolve(card);
      }),
    };
    const openTool = vi.fn((tool: string) => {
      order.push(`open ${tool}`);
      return Promise.resolve(designer);
    });
    renderHook(() => useChatBridge(layoutAdapter, 'layout', openTool));

    expect(await prepare([design])).toEqual([card]);
    expect(order).toEqual(['open designer', 'prepare']);
  });

  it('opens the layout editor for a layout change from the bin designer', async () => {
    const openTool = vi.fn(() => Promise.resolve(layoutAdapter));
    const designer = { place: () => 'app/designer', openDesign: () => null };
    renderHook(() => useChatBridge(designer, 'designer', openTool));

    const [prepared] = await prepare([
      { id: 'toolu_add', name: 'propose_changes', input: addBin.data },
    ]);
    expect(openTool).toHaveBeenCalledWith('layout');
    expect(prepared.kind).toBe('change');
  });

  it('stays in the tool for a change of that tool, for a read, and for changes that the app refuses', async () => {
    const openTool = vi.fn(() => Promise.resolve(layoutAdapter));
    renderHook(() => useChatBridge(layoutAdapter, 'layout', openTool));

    await prepare([{ id: 'a', name: 'propose_changes', input: {} }]);
    await prepare([{ id: 'r', name: 'read_my_design', input: {} }]);
    await prepare([design, { ...design, id: 'toolu_e' }]);
    await prepare([design, { id: 'a', name: 'propose_changes', input: {} }]);
    await prepare([{ ...design, input: { summary: 'Taller', target: 'open' } }]);
    await prepare([{ id: 'p', name: 'propose_cutout_changes', input: {} }]);
    await prepare([
      {
        id: 'toolu_look',
        name: 'propose_appearance_changes',
        input: { summary: 'Light', set: [{ path: 'theme', value: 'light' }] },
      },
    ]);
    expect(openTool).not.toHaveBeenCalled();
  });

  it('applies an appearance change from any tool, and keeps a decision with its own Undo', async () => {
    useSettingsStore.getState().updateSetting('theme', 'dark');
    const designer = { place: () => 'app/designer', openDesign: () => null };
    renderHook(() => useChatBridge(designer, 'designer'));
    const [card] = await prepare([
      {
        id: 'toolu_look',
        name: 'propose_appearance_changes',
        input: { summary: 'Light', set: [{ path: 'theme', value: 'light' }] },
      },
    ]);
    const result = await (held.bridge as ChatBridge).apply(card, live);
    expect(result).toEqual({ outcome: 'applied' });
    expect(useSettingsStore.getState().settings.theme).toBe('light');
    expect(useAskAiDecisions.getState().decisions.toolu_look).toMatchObject({
      outcome: 'applied',
      tool: 'appearance',
    });
    useSettingsStore.getState().resetSettingKeys(['theme']);
  });

  it('renames a layout from any tool, opens no tool, and keeps a decision with its own Undo', async () => {
    const library = useLibraryStore.getState().library;
    const desk = library.entries[0];
    useLibraryStore.setState({
      library: { ...library, entries: [{ ...desk, id: layoutId('desk'), name: 'Desk' }] },
    });
    useLayoutStore.setState((state) => ({
      activeLayoutId: layoutId('desk'),
      layout: { ...state.layout, name: 'Desk' },
    }));
    const designer = { place: () => 'app/designer', openDesign: () => null };
    const openTool = vi.fn(() => Promise.resolve(layoutAdapter));
    renderHook(() => useChatBridge(designer, 'designer', openTool));
    const [card] = await prepare([
      {
        id: 'toolu_name',
        name: 'rename_item',
        input: { kind: 'layout', id: 'desk', name: 'Garage drawer' },
      },
    ]);
    expect(openTool).not.toHaveBeenCalled();
    const result = await (held.bridge as ChatBridge).apply(card, live);
    expect(result).toEqual({
      outcome: 'applied',
      kind: 'layout',
      from: 'Desk',
      to: 'Garage drawer',
    });
    expect(useLibraryStore.getState().library.entries[0].name).toBe('Garage drawer');
    expect(useLayoutStore.getState().layout.name).toBe('Garage drawer');
    expect(useAskAiDecisions.getState().decisions.toolu_name).toMatchObject({
      outcome: 'applied',
      tool: 'rename',
    });
  });

  it('shows the card that asks for the tool when the tool does not open', async () => {
    for (const openTool of [
      vi.fn(() => Promise.resolve(null)),
      vi.fn(() => Promise.reject(new Error('offline'))),
    ]) {
      renderHook(() => useChatBridge(layoutAdapter, 'layout', openTool));
      const [prepared] = await prepare([design]);
      expect(openTool).toHaveBeenCalledWith('designer');
      expect(prepared).toMatchObject({ id: 'toolu_d', kind: 'change', unavailable: true });
    }
  });

  it('says that a design change failed only when Bins is on screen without its code', async () => {
    const unloaded = { place: () => 'app/designer', openDesign: () => null, loaded: () => null };
    const taller = { ...design, input: { summary: 'Taller', target: 'open' } };
    renderHook(() => useChatBridge(unloaded, 'designer'));
    const [inBins] = await prepare([taller]);
    expect(inBins).toMatchObject({ unavailable: true, data: { prepareFailed: true } });

    renderHook(() => useChatBridge(layoutAdapter, 'layout', () => Promise.resolve(unloaded)));
    const [opened] = await prepare([design]);
    expect(opened).toMatchObject({ unavailable: true, data: { prepareFailed: true } });
    const [elsewhere] = await prepare([taller]);
    expect(elsewhere.unavailable).toBe(true);
    expect(elsewhere.data).not.toHaveProperty('prepareFailed');
  });

  it('shows a card when the code of a change does not load in Bins, and keeps the reason for the model', async () => {
    const offline = {
      place: () => 'app/designer',
      openDesign: () => null,
      prepareChange: () => Promise.reject(new Error('offline')),
    };
    renderHook(() => useChatBridge(offline, 'designer'));
    const [failed] = await prepare([{ ...design, input: { summary: 'Taller', target: 'open' } }]);
    expect(failed).toMatchObject({ unavailable: true, data: { prepareFailed: true } });
    expect(isDecided(failed)).toBe(false);
    const sent = await resultOf(failed, {}, {}, live);
    expect(sent).toMatchObject({ status: 'shared', data: { reason: PREPARE_FAILED } });
  });

  it('reads the open design of the tool that the reader asked from', async () => {
    const open = { id: 'd1', name: 'Tray' };
    const designer = { place: () => 'app/designer', openDesign: vi.fn(() => open) };
    const openTool = vi.fn(() => Promise.resolve(layoutAdapter));
    renderHook(() => useChatBridge(designer, 'designer', openTool));

    await prepare([
      { id: 'r', name: 'read_my_design', input: {} },
      { id: 'a', name: 'propose_changes', input: {} },
    ]);
    expect(openTool).toHaveBeenCalledWith('layout');
    expect(designer.openDesign).toHaveBeenCalled();
  });

  it('waits for the code of the tool that the reader asked from, also when a change opens another tool', async () => {
    const library = useLibraryStore.getState().library;
    const desk = { ...library.entries[0], id: layoutId('desk'), name: 'Desk' };
    useLibraryStore.setState({ library: { ...library, entries: [desk] } });
    const screen = { findings: [] };
    let loaded = false;
    let finish: () => void = () => undefined;
    const loading = new Promise<void>((resolve) => {
      finish = resolve;
    }).then(() => {
      loaded = true;
    });
    const layout = {
      ...layoutAdapter,
      ready: () => loading,
      layoutScreen: () => (loaded ? screen : null),
    };
    const designer = {
      place: () => 'app/designer',
      openDesign: () => null,
      prepareChange: () => Promise.resolve(card),
    };
    renderHook(() => useChatBridge(layout, 'layout', () => Promise.resolve(designer)));

    const pending = prepare([{ id: 'r', name: 'read_my_layout', input: {} }, design]);
    // A task later, a read that did not wait has run.
    await new Promise((resolve) => setTimeout(resolve, 0));
    finish();
    const [read, change] = await pending;
    expect(read?.data).toMatchObject({ screen });
    expect(change).toEqual(card);
  });
});

describe('the screen of the tool', () => {
  it("starts to load the tool's code as the panel opens, and reads its screen with the layout", async () => {
    const library = useLibraryStore.getState().library;
    const desk = { ...library.entries[0], id: layoutId('desk'), name: 'Desk' };
    useLibraryStore.setState({ library: { ...library, entries: [desk] } });
    const screen = { findings: [] };
    const ready = vi.fn(() => Promise.resolve());
    const layoutScreen = vi.fn(() => screen);
    const layout = { place: () => 'app/layout', openDesign: () => null, ready, layoutScreen };
    renderHook(() => useChatBridge(layout, 'layout'));
    expect(ready).toHaveBeenCalledTimes(1);

    const [read] = await (held.bridge as ChatBridge).prepareCalls(
      [{ id: 'r', name: 'read_my_layout', input: {} }],
      new AbortController().signal
    );
    expect(read?.data).toMatchObject({ screen });
  });
});
