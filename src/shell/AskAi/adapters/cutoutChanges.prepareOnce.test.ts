import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BrowserCall, PreparedCall } from '@/agent/client/session';
import { prepareCutoutChanges } from '@/agent/reader/cutoutChanges';
import type * as Reader from '@/agent/reader/cutoutChanges';
import { useDesignerStore } from '@/features/bin-designer';
import { resetAllStores } from '@/test/testUtils';
import { useLayoutStore } from '@/core/store/layout';
import { useSettingsStore } from '@/core/store/settings';
import { mm } from '@/core/types';
import { setMeshOutlines } from '@/shared/generation/meshOutlines';
import { keepPhotoOutlines } from '@/features/ask-ai/utils/photoOutlineStore';
import { applyCutoutCall, prepareCutoutCall, previewCutoutCall } from './cutoutChanges';

vi.mock('@/agent/reader/cutoutChanges', async (importOriginal) => {
  const actual = await importOriginal<typeof Reader>();
  return { ...actual, prepareCutoutChanges: vi.fn(actual.prepareCutoutChanges) };
});

let seq = 0;
const call = (set: { path: string; value: unknown }[]): BrowserCall => ({
  id: `toolu_once_${++seq}`,
  name: 'propose_cutout_changes',
  input: { summary: 'Move a pocket', set },
});

async function prepared(browser: BrowserCall): Promise<PreparedCall> {
  const result = await prepareCutoutCall(browser);
  if (result === null) throw new Error('not a pocket call');
  return result;
}

beforeEach(() => {
  resetAllStores();
  vi.mocked(prepareCutoutChanges).mockClear();
  const params = useDesignerStore.getState().params;
  useDesignerStore.setState({ currentDesignId: 'd1', designName: 'Tray', itemKind: 'bin' });
  useDesignerStore.getState().setParams({
    style: 'solid',
    base: { ...params.base, solid: true },
    cutouts: [
      {
        ...params.cutouts.at(0),
        id: 'p1',
        shape: 'rectangle',
        x: 2,
        y: 2,
        width: 20,
        depth: 10,
        cutDepth: 5,
        rotation: 0,
        label: '',
        groupId: null,
      } as never,
    ],
  });
});

describe('one preparation for the card, the preview and Apply', () => {
  it('prepares the call once while the design stays as it was', async () => {
    const card = await prepared(call([{ path: 'p1.x', value: 4 }]));
    previewCutoutCall(card);
    expect(await applyCutoutCall(card)).toMatchObject({ outcome: 'applied', changed: 1 });
    expect(prepareCutoutChanges).toHaveBeenCalledTimes(1);
  });

  it.each([
    [
      'the half-grid mode',
      () => {
        const ui = useDesignerStore.getState().ui;
        useDesignerStore.setState({ ui: { ...ui, halfGridMode: !ui.halfGridMode } });
      },
    ],
    [
      'the print bed',
      () => {
        const layout = useLayoutStore.getState().layout;
        useLayoutStore.setState({
          layout: { ...layout, printBedSize: mm(layout.printBedSize + 10) },
        });
      },
    ],
    [
      'the nozzle',
      () => {
        const { printSettings } = useSettingsStore.getState().settings;
        useSettingsStore
          .getState()
          .updateSetting('printSettings', { ...printSettings, nozzleSizeMm: 0.6 });
      },
    ],
    ['a model outline', () => setMeshOutlines('hash-of-a-model', [])],
    ['a photo trace', () => keepPhotoOutlines('3f9a2c', new Map())],
  ])('prepares again when %s that the rules read changes', async (_name, change) => {
    const card = await prepared(call([{ path: 'p1.x', value: 4 }]));
    change();
    await applyCutoutCall(card);
    expect(prepareCutoutChanges).toHaveBeenCalledTimes(2);
  });

  it('prepares again on the live design after an edit, and refuses what changed', async () => {
    const card = await prepared(call([{ path: 'p1.x', value: 4 }]));
    useDesignerStore.getState().updateCutout('p1', { y: 6 });
    expect(await applyCutoutCall(card)).toMatchObject({ outcome: 'refused' });
    expect(prepareCutoutChanges).toHaveBeenCalledTimes(2);
  });
});
