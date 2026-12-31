// @vitest-environment jsdom
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { PreparedCall } from '@/agent/client/session';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { commandBus } from '@/core/cqrs';
import { createCqrsMutations } from '@/core/cqrs/integration/mutationsAdapter';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { OK, err, ok, storageUnavailable } from '@/core/result';
import { useLayoutStore, useLibraryStore } from '@/core/store';
import { layoutId } from '@/core/types';
import { getStaticTranslation as t } from '@/i18n';
import { createTestLayout, createTestLibrary, resetAllStores } from '@/test/testUtils';
import { plateSplitOf } from '@/agent/contract';
import { splitLayoutBaseplate } from '@/features/baseplate/domain';
import { registerPlateSplit } from '@/features/ask-ai/adapter';
import type { AskAiAdapter } from '../adapter';
import { useChatBridge } from '../hooks/useAskAiChat';
import { undoStepOf, useAskAiDecisions } from '../store/askAiDecisions';
import { useAskAiPrefs } from '../store/askAiPrefs';
import { applyCall } from './applyCall';
import type { ApplyContext } from './applyCall';
import type { ChatBridge } from './askAiChat';
import type * as AskAiChat from './askAiChat';
import { prepareBaseplateCall } from './baseplateCalls';
import { prepareManageCall } from './manageCalls';
import { prepareRenameCall } from './renameCalls';

const held = vi.hoisted(() => ({ bridge: null as unknown, switcher: {} as unknown }));
vi.mock('./askAiChat', async (original) => ({
  ...(await original<typeof AskAiChat>()),
  setChatBridge: (bridge: unknown) => {
    held.bridge = bridge;
  },
}));
vi.mock('@/shared/hooks/useLayoutSwitcher', () => ({ useLayoutSwitcher: () => held.switcher }));

const switcher = () => ({
  switchLayout: vi.fn(),
  createNewLayout: vi.fn(() => Promise.resolve(err(storageUnavailable('localStorage')))),
  duplicateLayout: vi.fn(),
  saveCurrentLayout: vi.fn(() => Promise.resolve(OK)),
});

const layoutTool: AskAiAdapter = { place: () => 'app/layout', openDesign: () => null };
const contextOf = (given: Partial<ApplyContext> = {}): ApplyContext => ({
  adapter: layoutTool,
  mutations: createCqrsMutations(commandBus),
  t,
  locale: 'en',
  signal: new AbortController().signal,
  sendReport: vi.fn(),
  layouts: switcher,
  ...given,
});

const magnets = (): PreparedCall =>
  prepareBaseplateCall({
    id: 'toolu_magnets',
    name: 'propose_baseplate_changes',
    input: { summary: 'Add magnets', set: [{ path: 'magnetHoles', value: true }] },
  });

beforeEach(() => {
  resetAllStores();
  useAskAiDecisions.setState({ decisions: {} });
  useAskAiPrefs.setState({ appliedOnce: false });
  const library = createTestLibrary(layoutId('desk'));
  const [entry] = library.entries;
  useLibraryStore.setState({
    library: { ...library, entries: [{ ...entry, id: layoutId('desk'), name: 'Desk' }] },
  });
  useLayoutStore.setState({
    layout: createTestLayout({ name: 'Desk', baseplateParams: DEFAULT_BASEPLATE_PARAMS }),
    activeLayoutId: layoutId('desk'),
  });
});

describe('the row of an applied change', () => {
  it('has the undo step of a baseplate change, with the settings of its card', async () => {
    await expect(applyCall(magnets(), contextOf())).resolves.toMatchObject({ outcome: 'applied' });
    const step = useHistoryStore.getState().past.at(-1)?.step;
    expect(step).toBeDefined();
    expect(undoStepOf('toolu_magnets')).toBe(step);
    expect(useAskAiDecisions.getState().decisions.toolu_magnets).toMatchObject({
      outcome: 'applied',
      summary: 'Add magnets',
      rows: { tool: 'baseplate', groups: [{ rows: [{ path: 'magnetHoles' }] }] },
    });
    expect(useAskAiPrefs.getState().appliedOnce).toBe(true);
  });

  it('has the undo step of a baseplate change, also with an edit while its facts load', async () => {
    onTestFinished(() => registerPlateSplit(null));
    let applied: number | undefined;
    registerPlateSplit(() => {
      applied = useHistoryStore.getState().past.at(-1)?.step;
      expect(undoStepOf('toolu_magnets')).toBe(applied);
      createCqrsMutations(commandBus).setName('Edited');
      return Promise.reject(new Error('offline'));
    });
    await applyCall(magnets(), contextOf());
    expect(useLayoutStore.getState().layout.name).toBe('Edited');
    expect(applied).toBeDefined();
    expect(undoStepOf('toolu_magnets')).toBe(applied);
  });

  it('asks the tool whether the changed plate has a shape', async () => {
    onTestFinished(() => registerPlateSplit(null));
    registerPlateSplit(() =>
      Promise.resolve((layout) => plateSplitOf(splitLayoutBaseplate(layout)))
    );
    const card = prepareBaseplateCall({
      id: 'toolu_whole',
      name: 'propose_baseplate_changes',
      input: { summary: 'Whole cells', set: [{ path: 'wholeCellsOnly', value: true }] },
    });
    const adapter = { ...layoutTool, plateShaped: () => false };
    expect(await applyCall(card, contextOf({ adapter }))).toHaveProperty('plate.wholeCellsIdle');
  });

  it('has no undo step of the layout for a rename, which has its own Undo', async () => {
    const input = { kind: 'layout', id: 'desk', name: 'Garage' };
    const card = await prepareRenameCall({ id: 'toolu_name', name: 'rename_item', input }, t);
    const steps = useHistoryStore.getState().past.length;
    await expect(applyCall(card, contextOf())).resolves.toMatchObject({ outcome: 'applied' });
    expect(useHistoryStore.getState().past).toHaveLength(steps + 1);
    expect(undoStepOf('toolu_name')).toBeUndefined();
    expect(useAskAiDecisions.getState().decisions.toolu_name).toMatchObject({
      outcome: 'applied',
      tool: 'rename',
    });
    expect(useAskAiPrefs.getState().appliedOnce).toBe(true);
  });

  it('has no undo step for a copy of a layout, also with an edit made during it', async () => {
    const context = contextOf();
    const duplicateLayout = vi.fn(() => {
      context.mutations.setName('Bench');
      return Promise.resolve(ok('copy'));
    });
    const input = { action: 'duplicate', kind: 'layout', id: 'desk' };
    const card = await prepareManageCall({ id: 'toolu_copy', name: 'manage_item', input }, t);
    const steps = useHistoryStore.getState().past.length;
    const layouts = () => ({ ...switcher(), duplicateLayout });
    await expect(applyCall(card, { ...context, layouts })).resolves.toMatchObject({
      outcome: 'applied',
      created: true,
    });
    expect(useHistoryStore.getState().past).toHaveLength(steps + 1);
    expect(undoStepOf('toolu_copy')).toBeUndefined();
  });
});

describe('the row of a change that the app refuses at Apply', () => {
  const refused = { outcome: 'refused', path: null, reason: 'The grid changed.' };
  const rowOf = (id: string) => useAskAiDecisions.getState().decisions[id];
  const cardOf = (id: string, data: unknown): PreparedCall => ({
    id,
    kind: 'change',
    title: 'Merge two compartments',
    preview: null,
    data,
    unavailable: false,
  });
  const toolThatAnswers = (result: unknown): AskAiAdapter => ({
    ...layoutTool,
    applyChange: () => Promise.resolve(result),
  });
  const openOther = (): void => {
    useLayoutStore.setState({ activeLayoutId: layoutId('other') });
  };

  it('says that a design change is not applied, also after a reload', async () => {
    const card = cardOf('toolu_design', { tool: 'design', input: {} });
    const result = await applyCall(card, contextOf({ adapter: toolThatAnswers(refused) }));
    expect(result).toBe(refused);
    const row = { outcome: 'declined', summary: 'Merge two compartments' };
    expect(rowOf('toolu_design')).toEqual(row);
    const kept: unknown = JSON.parse(sessionStorage.getItem('gridfinity:ask-ai-decisions') ?? '{}');
    expect(kept).toEqual({ toolu_design: row });
    expect(useAskAiPrefs.getState().appliedOnce).toBe(false);
  });

  it('says that a layout change is not applied', async () => {
    const ops = [{ op: 'setGridSize', width: 4, depth: 4 }];
    const card = cardOf('toolu_layout', { input: { summary: 'Grid', ops }, layoutId: 'desk' });
    openOther();
    await expect(applyCall(card, contextOf())).resolves.toMatchObject({ outcome: 'refused' });
    expect(rowOf('toolu_layout')).toEqual({ outcome: 'declined', summary: card.title });
  });

  it('says that a baseplate change is not applied', async () => {
    const card = magnets();
    openOther();
    await expect(applyCall(card, contextOf())).resolves.toMatchObject({ outcome: 'refused' });
    expect(rowOf('toolu_magnets')).toEqual({ outcome: 'declined', summary: 'Add magnets' });
  });

  it('says that an appearance change is not applied', async () => {
    const input = { summary: 'Light', set: [{ path: 'noSuchSetting', value: 'light' }] };
    const card = cardOf('toolu_look', { tool: 'appearance', input, changes: [] });
    await expect(applyCall(card, contextOf())).resolves.toMatchObject({ outcome: 'refused' });
    expect(rowOf('toolu_look')).toEqual({ outcome: 'declined', summary: card.title });
  });

  it('says that a rename is not applied', async () => {
    const input = { kind: 'layout', id: 'desk', name: 'Garage' };
    const card = await prepareRenameCall({ id: 'toolu_name', name: 'rename_item', input }, t);
    createCqrsMutations(commandBus).setName('Shed');
    await expect(applyCall(card, contextOf())).resolves.toMatchObject({ outcome: 'refused' });
    expect(rowOf('toolu_name')).toEqual({ outcome: 'declined', summary: card.title });
  });

  it('says that an export is not opened', async () => {
    const card = cardOf('toolu_export', { tool: 'export', input: {} });
    await applyCall(card, contextOf({ adapter: toolThatAnswers(refused) }));
    expect(rowOf('toolu_export')).toEqual({
      outcome: 'declined',
      summary: card.title,
      tool: 'export',
    });
  });

  it('leaves no row when some designs of the change were saved', async () => {
    const partly = { ...refused, made: [{ name: 'Tray', designId: 'tray' }] };
    const card = cardOf('toolu_partly', { tool: 'design', input: {} });
    await applyCall(card, contextOf({ adapter: toolThatAnswers(partly) }));
    expect(rowOf('toolu_partly')).toBeUndefined();
  });

  it('leaves no row when the new layout was made but not opened', async () => {
    const createNewLayout = vi.fn((name?: string) => {
      const { library } = useLibraryStore.getState();
      const [entry] = library.entries;
      const made = { ...entry, id: layoutId('shed'), name: name ?? '' };
      useLibraryStore.setState({ library: { ...library, entries: [entry, made] } });
      return Promise.resolve(err(storageUnavailable('localStorage')));
    });
    const input = { action: 'new', kind: 'layout', name: 'Shed' };
    const card = await prepareManageCall({ id: 'toolu_shed', name: 'manage_item', input }, t);
    const layouts = () => ({ ...switcher(), createNewLayout });
    await expect(applyCall(card, contextOf({ layouts }))).resolves.toMatchObject({
      outcome: 'refused',
      reason: expect.stringContaining('The app made the new layout') as string,
    });
    expect(rowOf('toolu_shed')).toBeUndefined();
  });

  it('leaves no row when the reader stops the change before it saves', async () => {
    const rename = { kind: 'layout', id: 'desk', name: 'Garage' };
    const make = { action: 'new', kind: 'layout', name: 'Shed' };
    const cards = [
      await prepareRenameCall({ id: 'toolu_name', name: 'rename_item', input: rename }, t),
      await prepareManageCall({ id: 'toolu_shed', name: 'manage_item', input: make }, t),
    ];
    for (const card of cards) {
      const stop = new AbortController();
      const applying = applyCall(card, contextOf({ signal: stop.signal }));
      stop.abort();
      await expect(applying).resolves.toMatchObject({
        outcome: 'refused',
        reason: expect.stringContaining('The reader stopped Apply') as string,
      });
      expect(rowOf(card.id)).toBeUndefined();
    }
  });
});

describe('a change that waits for the code of its tool', () => {
  it.each(['design', 'export', 'copySettings', 'baseplate'])(
    'writes in the tick that checks for a stop: %s',
    async (tool) => {
      const stop = new AbortController();
      const stoppedAtWrite: boolean[] = [];
      const write = (): void => {
        stoppedAtWrite.push(stop.signal.aborted);
      };
      onTestFinished(useLayoutStore.subscribe(write));
      const applyChange = (): Promise<unknown> => {
        write();
        return Promise.resolve({ outcome: 'refused', path: null, reason: 'No.' });
      };
      const adapter: AskAiAdapter = {
        ...layoutTool,
        ready: () => {
          const ready = Promise.resolve();
          // One microtask after the wait of the change ends.
          void ready.then(() => undefined).then(() => stop.abort());
          return ready;
        },
        loaded: () => ({ ...layoutTool, applyChange }),
      };
      const card = magnets();
      const call = tool === 'baseplate' ? card : { ...card, data: { tool, input: {} } };
      await applyCall(call, contextOf({ adapter, signal: stop.signal }));
      expect(stoppedAtWrite).toEqual([false]);
      expect(stop.signal.aborted).toBe(true);
    }
  );
});

it('takes the layout switcher of the last render, not the one of the render that set the bridge', async () => {
  const [first, last] = [switcher(), switcher()];
  held.switcher = first;
  const { rerender } = renderHook(() => useChatBridge(layoutTool));
  const bridge = held.bridge as ChatBridge;
  held.switcher = last;
  rerender();
  expect(held.bridge).toBe(bridge);
  const input = { action: 'new', kind: 'layout', name: 'Shed' };
  const card = await prepareManageCall({ id: 'toolu_new', name: 'manage_item', input }, t);
  await bridge.apply(card, new AbortController().signal);
  expect(first.createNewLayout).not.toHaveBeenCalled();
  expect(last.createNewLayout).toHaveBeenCalledWith('Shed');
});
