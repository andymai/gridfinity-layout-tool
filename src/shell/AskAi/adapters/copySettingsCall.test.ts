import { beforeEach, describe, expect, it } from 'vitest';
import type { BrowserCall } from '@/agent/client/session';
import { COPY_SETTING_IDS } from '@/agent/contract/openCopySettings';
import { copySettingsDataOf } from '@/features/ask-ai/utils/copySettingsCalls';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { closeDesignerDb } from '@/features/bin-designer/storage/designerDb';
import {
  createVariant,
  saveDesign,
  updateDesignParams,
} from '@/features/bin-designer/storage/DesignerStorage';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import type { BinParams, SavedDesign } from '@/features/bin-designer/types';
import { SYNC_SETTINGS } from '@/features/bin-designer/utils/settingsSync';
import { expectOk, resetAllStores } from '@/test/testUtils';
import { applyCopySettingsCall, prepareCopySettingsCall } from './copySettingsCall';

const deleteDb = (name: string): Promise<void> =>
  new Promise((resolve) => {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = () => resolve();
    request.onerror = () => resolve();
    request.onblocked = () => resolve();
  });

async function design(name: string, over: Partial<BinParams> = {}): Promise<SavedDesign> {
  return expectOk(
    await saveDesign({
      name,
      params: { ...DEFAULT_BIN_PARAMS, ...over },
      thumbnail: null,
      exportFileNameConfig: null,
    })
  );
}

const WHISKS: Partial<BinParams> = {
  wallThickness: 1.6,
  scoop: { ...DEFAULT_BIN_PARAMS.scoop, enabled: true },
};

const call = (input: unknown): BrowserCall => ({
  id: 'toolu_1',
  name: 'open_copy_settings',
  input,
});
const ui = () => useDesignerStore.getState().ui;

describe('the Copy settings window from a chat', () => {
  beforeEach(async () => {
    resetAllStores();
    useDesignerStore.setState(useDesignerStore.getInitialState());
    closeDesignerDb();
    await deleteDb('gridfinity-designer-v1');
  });

  it('names the same settings as the window', () => {
    expect([...COPY_SETTING_IDS]).toEqual(SYNC_SETTINGS.map(({ id }) => id));
  });

  it("opens the window with the card's source, designs and ticks", async () => {
    const whisks = await design('Whisks', WHISKS);
    const tea = await design('Tea bags');
    const clips = await design('Clips');
    const card = await prepareCopySettingsCall(
      call({ fromId: whisks.id, toIds: [tea.id, clips.id] })
    );
    expect(card.settled).toBeUndefined();
    const data = copySettingsDataOf(card);
    expect(data?.copy).toMatchObject({
      name: 'Whisks',
      settings: ['wallThickness', 'scoop'],
      designs: 2,
      skips: 0,
    });
    expect(data?.labels).toEqual(['binDesigner.wallThickness', 'binDesigner.fingerScoop']);
    expect(await applyCopySettingsCall(card)).toEqual({
      outcome: 'opened',
      name: 'Whisks',
      settings: ['wallThickness', 'scoop'],
      designs: 2,
      skips: 0,
    });
    expect(ui().settingsSyncTargets).toEqual([tea.id, clips.id]);
    expect(ui().settingsSyncAsked).toEqual({
      sourceId: whisks.id,
      ticked: ['wallThickness', 'scoop'],
    });
  });

  it('ticks the settings that the chat names, in the order of the panel', async () => {
    const whisks = await design('Whisks', WHISKS);
    const tea = await design('Tea bags');
    const card = await prepareCopySettingsCall(
      call({ fromId: whisks.id, toIds: [tea.id], settings: ['scoop', 'height'] })
    );
    expect(copySettingsDataOf(card)?.copy).toMatchObject({
      settings: ['height', 'scoop'],
      designs: 1,
    });
  });

  it('copies from the open design when the chat names none', async () => {
    const whisks = await design('Whisks', WHISKS);
    const tea = await design('Tea bags');
    useDesignerStore.setState({ currentDesignId: whisks.id, params: whisks.params });
    const card = await prepareCopySettingsCall(call({ toIds: [tea.id] }));
    expect(copySettingsDataOf(card)?.copy).toMatchObject({ fromId: whisks.id, name: 'Whisks' });
  });

  it('offers the parent of a linked variant', async () => {
    const whisks = await design('Whisks', WHISKS);
    const tea = await design('Tea bags');
    const variant = expectOk(await createVariant(tea.id, 'Tea bags, tall', {}));
    const card = await prepareCopySettingsCall(call({ fromId: whisks.id, toIds: [variant.id] }));
    expect(card.settled).toMatchObject({
      outcome: 'refused',
      reason: expect.stringContaining(`Copy to its parent, id ${JSON.stringify(tea.id)}`),
    });
  });

  it('opens nothing when a design changes after the card', async () => {
    const whisks = await design('Whisks', WHISKS);
    const tea = await design('Tea bags');
    const clips = await design('Clips');
    const card = await prepareCopySettingsCall(
      call({ fromId: whisks.id, toIds: [tea.id, clips.id] })
    );
    expectOk(await updateDesignParams(clips.id, { ...DEFAULT_BIN_PARAMS, ...WHISKS }));
    expect(await applyCopySettingsCall(card)).toMatchObject({
      outcome: 'refused',
      reason: expect.stringContaining('the designs changed after the card showed'),
    });
    expect(ui().settingsSyncTargets).toBeNull();
  });

  it('opens nothing when a new design takes the place of the unsaved design of the card', async () => {
    const tea = await design('Tea bags');
    const params = { ...DEFAULT_BIN_PARAMS, ...WHISKS };
    useDesignerStore.setState({ currentDesignId: null, designName: 'Untitled Bin', params });
    const card = await prepareCopySettingsCall(call({ toIds: [tea.id] }));
    expect(copySettingsDataOf(card)?.copy).toMatchObject({ fromId: 'unsaved' });
    useDesignerStore.getState().newDesign();
    useDesignerStore.setState({ designName: 'Untitled Bin', params });
    expect(await applyCopySettingsCall(card)).toMatchObject({
      outcome: 'refused',
      reason: expect.stringContaining('the designs changed after the card showed'),
    });
    expect(ui().settingsSyncTargets).toBeNull();
  });

  it('opens nothing after a Stop', async () => {
    const whisks = await design('Whisks', WHISKS);
    const tea = await design('Tea bags');
    const card = await prepareCopySettingsCall(call({ fromId: whisks.id, toIds: [tea.id] }));
    const stop = new AbortController();
    stop.abort();
    await expect(applyCopySettingsCall(card, stop.signal)).rejects.toThrow();
    expect(ui().settingsSyncTargets).toBeNull();
  });
});
