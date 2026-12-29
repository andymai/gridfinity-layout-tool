import { describe, it, expect, beforeEach } from 'vitest';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import { DEFAULT_BIN_PARAMS, DESIGNER_CONSTRAINTS } from '@/features/bin-designer/constants';
import { resolveInteriorCard } from '@/features/bin-designer/types';
import { resetAllStores } from '@/test/testUtils';
import {
  canStartScan,
  returnInterior,
  selectCanStartScan,
  startScan,
  startToolSet,
} from '@/features/bin-designer/utils/startScan';

describe('startScan', () => {
  beforeEach(() => {
    useDesignerStore.setState(useDesignerStore.getInitialState());
  });

  it('switches a divided bin to Custom Cutouts and opens the editor with scanning up', () => {
    const before = useDesignerStore.getState();
    expect(before.params.style).not.toBe('solid');
    const undoDepth = before.history.past.length;

    startScan('interior_link');

    const s = useDesignerStore.getState();
    expect(s.params.style).toBe('solid');
    expect(s.params.base.solid).toBe(true);
    expect(s.ui.interiorCard).toBe('solid');
    expect(s.ui.cutoutEditorOpen).toBe(true);
    expect(s.ui.cutoutTarget).toBe('bin');
    expect(s.ui.scanDialogSource).toBe('interior_link');
    expect(s.history.past.length).toBe(undoDepth + 1);
  });

  it('opens the phone flow without the cut editor below desktop', () => {
    startScan('card', { phone: true });
    const s = useDesignerStore.getState();
    expect(s.params.style).toBe('solid');
    expect(s.ui.phoneScanSource).toBe('card');
    expect(s.ui.cutoutEditorOpen).toBe(false);
    expect(s.ui.scanDialogSource).toBeNull();
  });

  it('leaves a Custom Cutouts bin as it is', () => {
    startScan('card');
    const params = useDesignerStore.getState().params;
    const undoDepth = useDesignerStore.getState().history.past.length;

    startScan('card');

    expect(useDesignerStore.getState().params).toBe(params);
    expect(useDesignerStore.getState().history.past.length).toBe(undoDepth);
  });
});

describe('returnInterior', () => {
  const store = () => useDesignerStore.getState();

  beforeEach(() => {
    resetAllStores();
    useDesignerStore.setState(useDesignerStore.getInitialState());
    const { label, scoop } = store().params;
    store().setParams({
      label: { ...label, enabled: true },
      scoop: { ...scoop, enabled: true },
    });
    store().setCompartmentGrid(3, 2);
  });

  const starts: ReadonlyArray<readonly [string, () => void]> = [
    ['the scan window', () => startScan('interior_link')],
    ['the phone scan', () => startScan('interior_link', { phone: true })],
    ['the tool set window', startToolSet],
  ];

  it.each(starts)('gives the bin back after %s', (_name, start) => {
    store().setInteriorCard('bento');
    useDesignerStore.setState((s) => ({
      ui: { ...s.ui, halfGridMode: true, shapeEditorOpen: true },
    }));
    const before = store();

    start();
    expect(store().params.style).toBe('solid');
    returnInterior();

    const after = store();
    expect(after.params).toEqual(before.params);
    expect(after.history.past).toHaveLength(before.history.past.length);
    expect(resolveInteriorCard(after.params.style, after.ui.interiorCard)).toBe('bento');
    expect(after.ui.cutoutEditorOpen).toBe(false);
    expect(after.ui.halfGridMode).toBe(true);
    expect(after.ui.shapeEditorOpen).toBe(true);
  });

  it.each(starts)('gives the bin back when %s starts twice', (_name, start) => {
    store().setInteriorCard('bento');
    const before = store();

    start();
    start();
    returnInterior();

    const after = store();
    expect(after.params).toEqual(before.params);
    expect(after.history.past).toHaveLength(before.history.past.length);
    expect(after.ui.interiorCard).toBe('bento');
    expect(after.ui.cutoutEditorOpen).toBe(false);
  });

  it('leaves a bin that changed before a second scan started', () => {
    startScan('interior_link');
    store().setParams({ width: 5 });
    const { params } = store();

    startScan('palette');
    returnInterior();

    expect(store().params).toBe(params);
    expect(store().ui.cutoutEditorOpen).toBe(true);
  });

  it('keeps every undo step when the history was full', () => {
    for (let i = 0; i < DESIGNER_CONSTRAINTS.MAX_HISTORY; i++) store().pushHistory();
    const { past } = store().history;
    expect(past).toHaveLength(DESIGNER_CONSTRAINTS.MAX_HISTORY);

    startScan('interior_link');
    returnInterior();

    expect(store().history.past).toEqual(past);
  });

  it('leaves a bin that was Custom Cutouts before, with the editor open', () => {
    startScan('interior_link');
    store().closeScanDialog();
    const { params, history } = store();

    startScan('card');
    returnInterior();

    expect(store().params).toBe(params);
    expect(store().history.past).toHaveLength(history.past.length);
    expect(store().ui.cutoutEditorOpen).toBe(true);
  });

  it('writes nothing after an Undo while the window is open', () => {
    const { params, history } = store();
    startScan('interior_link');
    store().undo();

    returnInterior();

    expect(store().params).toEqual(params);
    expect(store().history.past).toHaveLength(history.past.length);
  });

  it('writes nothing over another design that opened meanwhile', () => {
    startScan('interior_link');
    store().newDesign();
    store().setParams({ width: 5 });
    const { params } = store();

    returnInterior();

    expect(store().params).toBe(params);
  });

  it('leaves a bin made for the scan as Custom Cutouts', () => {
    startScan('palette', { growBin: true });
    returnInterior();
    expect(store().params.style).toBe('solid');
    expect(store().ui.cutoutEditorOpen).toBe(true);
  });

  const closes: ReadonlyArray<readonly [string, () => void, () => void]> = [
    ['the scan window', () => startScan('card'), () => store().closeScanDialog()],
    ['the phone scan', () => startScan('card', { phone: true }), () => store().closePhoneScan()],
    ['the tool set window', startToolSet, () => store().closeToolSetDialog()],
    ['the cut editor', () => startScan('card'), () => store().setCutoutEditorOpen(false)],
    ['a switch to Bento', () => startScan('card'), () => store().setBentoWorkspaceOpen(true)],
  ];

  it.each(closes)('forgets the switch when %s closes by itself', (_name, start, close) => {
    start();
    close();
    const { params } = store();

    store().openScanDialog('header');
    returnInterior();

    expect(store().params).toBe(params);
    expect(store().ui.scanDialogSource).toBe('header');
  });
});

describe('canStartScan', () => {
  it('is true for a default bin, which switches to Custom Cutouts cleanly', () => {
    expect(canStartScan(DEFAULT_BIN_PARAMS)).toBe(true);
  });

  it('is false when an interior lightweight floor rules cutouts out', () => {
    expect(
      canStartScan({
        ...DEFAULT_BIN_PARAMS,
        base: { ...DEFAULT_BIN_PARAMS.base, lightweight: true, lightweightMode: 'interior' },
      })
    ).toBe(false);
  });
});

describe('scan dialog state', () => {
  beforeEach(() => {
    useDesignerStore.setState(useDesignerStore.getInitialState());
  });

  it('closes with the editor, and with a switch to the bento workspace', () => {
    const s = useDesignerStore.getState();
    s.openScanDialog('header');
    s.setCutoutEditorOpen(false);
    expect(useDesignerStore.getState().ui.scanDialogSource).toBeNull();

    s.openScanDialog('header');
    s.setBentoWorkspaceOpen(true);
    expect(useDesignerStore.getState().ui.scanDialogSource).toBeNull();
    expect(useDesignerStore.getState().ui.cutoutEditorOpen).toBe(false);
  });

  it('opens on the bin even when the editor was on the lid', () => {
    const s = useDesignerStore.getState();
    s.setCutoutEditorOpen(true, 'lid');
    s.openScanDialog('toolbar');
    expect(useDesignerStore.getState().ui.cutoutTarget).toBe('bin');
    s.closeScanDialog();
    expect(useDesignerStore.getState().ui.scanDialogSource).toBeNull();
    expect(useDesignerStore.getState().ui.cutoutEditorOpen).toBe(true);
  });
});

describe('selectCanStartScan', () => {
  it('answers like canStartScan and follows a params change', () => {
    const blocked = {
      ...DEFAULT_BIN_PARAMS,
      base: { ...DEFAULT_BIN_PARAMS.base, lightweight: true, lightweightMode: 'interior' as const },
    };
    expect(selectCanStartScan({ params: DEFAULT_BIN_PARAMS })).toBe(true);
    expect(selectCanStartScan({ params: blocked })).toBe(false);
    expect(selectCanStartScan({ params: DEFAULT_BIN_PARAMS })).toBe(true);
  });
});

describe('startToolSet', () => {
  beforeEach(() => {
    useDesignerStore.setState(useDesignerStore.getInitialState());
  });

  it('switches a divided bin to Custom Cutouts and opens the tool set dialog on the bin', () => {
    useDesignerStore.getState().setCutoutEditorOpen(true, 'lid');
    startToolSet();
    const s = useDesignerStore.getState();
    expect(s.params.style).toBe('solid');
    expect(s.ui.interiorCard).toBe('solid');
    expect(s.ui.cutoutEditorOpen).toBe(true);
    expect(s.ui.cutoutTarget).toBe('bin');
    expect(s.ui.toolSetDialog).toEqual({ setId: null });
  });
});
