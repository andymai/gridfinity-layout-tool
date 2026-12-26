// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { err, storageUnavailable } from '@/core/result';
import { expectOk } from '@/test/testUtils';
import { DEFAULT_BIN_PARAMS } from './constants/defaults';
import { isEditedInDesigner, writeOverDesign } from './designWriteApi';
import { settleDesignSaves } from './hooks/designSaveGate';
import * as designerStorage from './storage/DesignerStorage';
import { loadDesign, saveDesign } from './storage/DesignerStorage';
import { DESIGNS_STORE, getDb } from './storage/designerDb';
import { useDesignerStore } from './store/designer';
import type { SavedDesign } from './types';

const wide = { ...DEFAULT_BIN_PARAMS, width: 3 };
const tray = async (): Promise<SavedDesign> =>
  expectOk(
    await saveDesign({
      name: 'Tray',
      params: DEFAULT_BIN_PARAMS,
      thumbnail: null,
      exportFileNameConfig: null,
    })
  );

beforeEach(() => {
  vi.restoreAllMocks();
  useDesignerStore.setState(useDesignerStore.getInitialState());
});

describe('writeOverDesign', () => {
  it('writes the settings over the design', async () => {
    const design = await tray();
    expect(await writeOverDesign(design, wide)).toBe('written');
    expect(expectOk(await loadDesign(design.id)).params?.width).toBe(3);
  });

  it('writes nothing over a design that changed since the read', async () => {
    const design = await tray();
    await writeOverDesign(design, { ...DEFAULT_BIN_PARAMS, width: 4 });
    expect(await writeOverDesign(design, wide)).toBe('unwritten');
    expect(expectOk(await loadDesign(design.id)).params?.width).toBe(4);
  });

  it('writes nothing over a save of another tab that lands during the write', async () => {
    const design = await tray();
    const db = await getDb();
    let theirs: Promise<unknown> | undefined;
    // The last check before the write, so this save is in no queue of this tab.
    const stays = (): boolean => {
      theirs ??= db.put(DESIGNS_STORE, {
        ...design,
        params: { ...DEFAULT_BIN_PARAMS, width: 5 },
        updatedAt: new Date(Date.parse(design.updatedAt) + 1).toISOString(),
      });
      return true;
    };
    expect(await writeOverDesign(design, wide, stays)).toBe('unwritten');
    await theirs;
    expect(expectOk(await loadDesign(design.id)).params?.width).toBe(5);
  });

  it('holds back a design that opens during the write, until the write is stored', async () => {
    const design = await tray();
    const { replaceDesignParams } = designerStorage;
    let opened: ReturnType<typeof loadDesign> | undefined;
    vi.spyOn(designerStorage, 'replaceDesignParams').mockImplementationOnce(async (...args) => {
      opened = settleDesignSaves().then(() => loadDesign(design.id));
      await new Promise((resolve) => setTimeout(resolve, 0));
      return replaceDesignParams(...args);
    });
    expect(await writeOverDesign(design, wide)).toBe('written');
    if (opened === undefined) throw new Error('no write');
    expect(expectOk(await opened).params?.width).toBe(3);
  });

  it('writes nothing under an edit in the open editor that is not stored yet', async () => {
    const design = await tray();
    useDesignerStore.setState({
      currentDesignId: design.id,
      params: { ...DEFAULT_BIN_PARAMS, depth: 4 },
    });
    expect(await writeOverDesign(design, wide)).toBe('unwritten');
    expect(expectOk(await loadDesign(design.id)).params?.width).toBe(DEFAULT_BIN_PARAMS.width);
  });

  it('says so when the write landed under a new edit and cannot be taken back', async () => {
    const design = await tray();
    useDesignerStore.setState({ currentDesignId: design.id, params: DEFAULT_BIN_PARAMS });
    const { replaceDesignParams } = designerStorage;
    vi.spyOn(designerStorage, 'replaceDesignParams')
      .mockImplementationOnce(async (...args) => {
        const written = await replaceDesignParams(...args);
        useDesignerStore.setState({ params: { ...DEFAULT_BIN_PARAMS, depth: 4 } });
        return written;
      })
      .mockResolvedValueOnce(err(storageUnavailable('indexedDB', new Error('busy'))));
    expect(await writeOverDesign(design, wide)).toBe('stuck');
  });

  it('writes nothing over an edit that starts while the write looks up the open design', async () => {
    const [design, other] = [await tray(), await tray()];
    useDesignerStore.setState({ currentDesignId: other.id, params: DEFAULT_BIN_PARAMS });
    // Loaded now, so the call below reaches its first storage read at once.
    const { asBin, writeParams } = await import('./utils/writeOverDesign');
    const target = asBin(design);
    if (target === null) throw new Error('not a bin');
    const writing = writeParams(target, wide);
    const edited = { ...DEFAULT_BIN_PARAMS, depth: 4 };
    useDesignerStore.setState({ currentDesignId: design.id, params: edited });
    expect(await writing).toBe('unwritten');
    expect(useDesignerStore.getState().params.depth).toBe(4);
    expect(expectOk(await loadDesign(design.id)).params?.width).toBe(DEFAULT_BIN_PARAMS.width);
  });
});

describe('isEditedInDesigner', () => {
  it('is true only while the open editor holds an edit of this design that is not stored', async () => {
    const [design, other] = [await tray(), await tray()];
    useDesignerStore.setState({ currentDesignId: design.id, params: DEFAULT_BIN_PARAMS });
    expect(await isEditedInDesigner(design)).toBe(false);
    useDesignerStore.setState({ params: { ...DEFAULT_BIN_PARAMS, depth: 4 } });
    expect(await isEditedInDesigner(design)).toBe(true);
    expect(await isEditedInDesigner(other)).toBe(false);
  });
});
