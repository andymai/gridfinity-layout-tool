// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { expectOk } from '@/test/testUtils';
import { DEFAULT_BIN_PARAMS } from './constants/defaults';
import { writeOverDesign } from './designWriteApi';
import { loadDesign, saveDesign } from './storage/DesignerStorage';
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

beforeEach(() => useDesignerStore.setState(useDesignerStore.getInitialState()));

describe('writeOverDesign', () => {
  it('writes the settings over the design', async () => {
    const design = await tray();
    expect((await writeOverDesign(design, wide))?.width).toBe(3);
    expect(expectOk(await loadDesign(design.id)).params?.width).toBe(3);
  });

  it('writes nothing over a design that changed since the read', async () => {
    const design = await tray();
    await writeOverDesign(design, { ...DEFAULT_BIN_PARAMS, width: 4 });
    expect(await writeOverDesign(design, wide)).toBeNull();
    expect(expectOk(await loadDesign(design.id)).params?.width).toBe(4);
  });

  it('writes nothing under an edit in the open editor that is not stored yet', async () => {
    const design = await tray();
    useDesignerStore.setState({
      currentDesignId: design.id,
      params: { ...DEFAULT_BIN_PARAMS, depth: 4 },
    });
    expect(await writeOverDesign(design, wide)).toBeNull();
    expect(expectOk(await loadDesign(design.id)).params?.width).toBe(DEFAULT_BIN_PARAMS.width);
  });
});
