import { describe, it, expect, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useTypeSection } from './useTypeSection';
import { useDesignerStore } from '@/features/bin-designer/store';
import { useSettingsStore } from '@/core/store/settings';
import { DEFAULT_BIN_PARAMS, DEFAULT_UI_STATE } from '@/features/bin-designer/constants';
import { DEFAULT_TEXT_STYLE_DEFAULTS, TEXT_PRESETS } from '@/features/bin-designer/types';

const setStyle = (partial: Partial<typeof DEFAULT_TEXT_STYLE_DEFAULTS>) =>
  useDesignerStore.setState({
    params: { ...DEFAULT_BIN_PARAMS, textDefaults: { ...DEFAULT_TEXT_STYLE_DEFAULTS, ...partial } },
  });

describe('useTypeSection', () => {
  beforeEach(() => {
    useDesignerStore.setState((s) => ({
      params: { ...DEFAULT_BIN_PARAMS },
      ui: { ...DEFAULT_UI_STATE },
      generation: { ...s.generation, mesh: null },
    }));
  });

  it('derives the active preset from the fields rather than a stored id', () => {
    setStyle(TEXT_PRESETS.engineering);
    expect(renderHook(() => useTypeSection()).result.current.state.activePreset).toBe(
      'engineering'
    );
  });

  it('reports a custom style once any preset field is changed', () => {
    setStyle({ ...TEXT_PRESETS.engineering, anchor: 'top-right' });
    expect(renderHook(() => useTypeSection()).result.current.state.activePreset).toBeNull();
  });

  it('applies a preset as a whole style, stranding nothing from the previous one', () => {
    setStyle({ ...TEXT_PRESETS.engineering, tracking: 0.3 });
    const { result } = renderHook(() => useTypeSection());
    act(() => result.current.handlers.applyPreset('classic'));
    expect(useDesignerStore.getState().params.textDefaults).toEqual(TEXT_PRESETS.classic);
  });

  it('steps land on the control grid, not on an offset carried from a preset', () => {
    setStyle({ margin: 3.2 });
    const { result } = renderHook(() => useTypeSection());
    act(() => result.current.handlers.step('margin', 1));
    // 3.2 + 0.5 = 3.7, snapped to the 0.5 grid.
    expect(useDesignerStore.getState().params.textDefaults.margin).toBe(3.5);
  });

  it('clamps a step at the bound instead of running past it', () => {
    setStyle({ depth: 3 });
    const { result } = renderHook(() => useTypeSection());
    act(() => result.current.handlers.step('depth', 1));
    expect(useDesignerStore.getState().params.textDefaults.depth).toBe(3);
  });
});

describe('useTypeSection stem fix', () => {
  beforeEach(() => {
    useDesignerStore.setState((s) => ({
      params: { ...DEFAULT_BIN_PARAMS },
      ui: { ...DEFAULT_UI_STATE },
      generation: { ...s.generation, mesh: null },
    }));
  });

  it('reaches for the heavier cut first, since it moves no caption', () => {
    setStyle({ font: 'atkinson', autoTracking: false });
    const { result } = renderHook(() => useTypeSection());
    act(() => result.current.handlers.fixStem());
    const after = useDesignerStore.getState().params.textDefaults;
    expect(after.font).toBe('atkinson-bold');
    expect(after.autoTracking).toBe(false);
  });

  it('opens tracking when the family has no heavier cut', () => {
    setStyle({ font: 'barlow-condensed', autoTracking: false });
    const { result } = renderHook(() => useTypeSection());
    act(() => result.current.handlers.fixStem());
    expect(useDesignerStore.getState().params.textDefaults.autoTracking).toBe(true);
  });

  const stem = (typeStem: Record<string, unknown>) =>
    useDesignerStore.setState({
      generation: {
        ...useDesignerStore.getState().generation,
        status: 'complete',
        builtEpoch: useDesignerStore.getState().generation.epoch,
        mesh: { typeStem: { minStemMm: 0.3, fontSizeMm: 4, ...typeStem } },
      },
    } as never);
  const exhausted = { font: 'barlow-condensed', autoTracking: true } as const;

  it('grows the type only once the cheaper moves are exhausted', () => {
    setStyle({ ...exhausted, sizeMode: 'auto', fixedSize: 4 });
    stem({ roomMm: 12, minRoomMm: 12 });
    const { result } = renderHook(() => useTypeSection());
    act(() => result.current.handlers.fixStem());
    const after = useDesignerStore.getState().params.textDefaults;
    expect(after.sizeMode).toBe('fixed');
    expect(after.fixedSize).toBeGreaterThan(4);
    // The floor moves with it, or auto-fit could still drop back below it.
    expect(after.minFontSize).toBe(after.fixedSize);
  });

  it('stops the smallest size at the tightest caption room, so no caption drops', () => {
    setStyle({ ...exhausted, sizeMode: 'fixed', fixedSize: 6, minFontSize: 3 });
    stem({ roomMm: 12, minRoomMm: 4.86 });
    const { result } = renderHook(() => useTypeSection());
    act(() => result.current.handlers.fixStem());
    const after = useDesignerStore.getState().params.textDefaults;
    expect(after.fixedSize).toBe(9);
    expect(after.minFontSize).toBe(4.8);
  });

  it('offers no size step while another caption prints in a room under the smallest size', () => {
    setStyle({ ...exhausted, sizeMode: 'fixed', fixedSize: 3, minFontSize: 5 });
    stem({ roomMm: 12, minRoomMm: 4 });
    const { result } = renderHook(() => useTypeSection());
    expect(result.current.state.stemFixAction).toBeNull();
    expect(result.current.state.stemOtherCaptionFull).toBe(true);
    const before = useDesignerStore.getState().params;
    act(() => result.current.handlers.fixStem());
    expect(useDesignerStore.getState().params).toBe(before);
  });

  it('never lowers a smallest size the user set', () => {
    setStyle({ ...exhausted, sizeMode: 'fixed', fixedSize: 6, minFontSize: 5 });
    stem({ roomMm: 12, minRoomMm: 4 });
    const { result } = renderHook(() => useTypeSection());
    act(() => result.current.handlers.fixStem());
    expect(useDesignerStore.getState().params.textDefaults.minFontSize).toBe(5);
  });

  it('deepens the tab when the caption already fills it, lifting a set shelf height', () => {
    setStyle({ ...exhausted });
    useDesignerStore.setState((s) => ({
      params: { ...s.params, label: { ...s.params.label, depth: 8, height: 10 } },
    }));
    stem({ roomMm: 4, minRoomMm: 4, fontSizeMm: 4, atRoom: true, deeperTabMm: 12 });
    const { result } = renderHook(() => useTypeSection());
    expect(result.current.state.stemFixAction).toBe('deeperTabs');
    const before = useDesignerStore.getState().params.textDefaults;
    act(() => result.current.handlers.fixStem());
    const after = useDesignerStore.getState().params;
    expect(after.label.depth).toBe(12);
    expect(after.label.height).toBe(13);
    expect(after.textDefaults).toEqual(before);
  });

  it('raises a fixed size below the grown caption with the depth, in one undo step', () => {
    setStyle({ ...exhausted, sizeMode: 'fixed', fixedSize: 5 });
    useDesignerStore.setState((s) => ({
      params: { ...s.params, label: { ...s.params.label, depth: 8 } },
    }));
    stem({ roomMm: 4, minRoomMm: 4, fontSizeMm: 4, atRoom: true, deeperTabMm: 12 });
    const { result } = renderHook(() => useTypeSection());
    const past = useDesignerStore.getState().history.past.length;
    act(() => result.current.handlers.fixStem());
    const after = useDesignerStore.getState();
    expect(after.params.label.depth).toBe(12);
    expect(after.params.textDefaults.fixedSize).toBe(6);
    expect(after.history.past).toHaveLength(past + 1);
    act(() => useDesignerStore.getState().undo());
    const undone = useDesignerStore.getState().params;
    expect(undone.label.depth).toBe(8);
    expect(undone.textDefaults.fixedSize).toBe(5);
  });

  it("raises the label's own size ceiling with the depth, and leaves the design's sizes", () => {
    setStyle({ ...exhausted });
    useDesignerStore.setState((s) => ({
      params: {
        ...s.params,
        label: { ...s.params.label, depth: 8, textStyle: { fontSizeOverride: 5 } },
      },
    }));
    const defaults = useDesignerStore.getState().params.textDefaults;
    stem({ roomMm: 4, minRoomMm: 4, fontSizeMm: 4, atRoom: true, deeperTabMm: 12 });
    const { result } = renderHook(() => useTypeSection());
    act(() => result.current.handlers.fixStem());
    const after = useDesignerStore.getState().params;
    expect(after.label.depth).toBe(12);
    expect(after.label.textStyle).toEqual({ fontSizeOverride: 6 });
    expect(after.textDefaults).toEqual(defaults);
  });

  it('holds the deeper tab while a build runs, whose measurement may differ', () => {
    setStyle({ ...exhausted });
    useDesignerStore.setState((s) => ({
      params: { ...s.params, label: { ...s.params.label, depth: 8 } },
    }));
    stem({ roomMm: 4, minRoomMm: 4, fontSizeMm: 4, atRoom: true, deeperTabMm: 12 });
    act(() => useDesignerStore.getState().setGenerationStatus('generating'));
    const { result } = renderHook(() => useTypeSection());
    expect(result.current.state.stemFixAction).toBe('deeperTabs');
    expect(result.current.state.stemFixDisabled).toBe(true);
    act(() => result.current.handlers.fixStem());
    expect(useDesignerStore.getState().params.label.depth).toBe(8);
  });

  it('holds the measured fixes after an edit that has not built yet', () => {
    setStyle({ ...exhausted });
    useDesignerStore.setState((s) => ({
      params: { ...s.params, label: { ...s.params.label, depth: 8 } },
    }));
    stem({ roomMm: 4, minRoomMm: 4, fontSizeMm: 4, atRoom: true, deeperTabMm: 12 });
    const built = useDesignerStore.getState().generation.epoch;
    act(() =>
      useDesignerStore.setState((s) => ({ generation: { ...s.generation, epoch: built + 1 } }))
    );
    const { result } = renderHook(() => useTypeSection());
    expect(result.current.state.stemFixDisabled).toBe(true);
    act(() => result.current.handlers.fixStem());
    expect(useDesignerStore.getState().params.label.depth).toBe(8);

    setStyle({ ...exhausted, sizeMode: 'auto', fixedSize: 4 });
    stem({ roomMm: 12, minRoomMm: 12 });
    act(() =>
      useDesignerStore.setState((s) => ({ generation: { ...s.generation, epoch: built + 2 } }))
    );
    expect(result.current.state.stemFixAction).toBe('size');
    expect(result.current.state.stemFixDisabled).toBe(true);
    act(() => result.current.handlers.fixStem());
    expect(useDesignerStore.getState().params.textDefaults.sizeMode).toBe('auto');
  });

  it('never offers a depth the tabs already reach, from a measurement of an older build', () => {
    setStyle({ ...exhausted });
    useDesignerStore.setState((s) => ({
      params: { ...s.params, label: { ...s.params.label, depth: 14 } },
    }));
    stem({ roomMm: 4, minRoomMm: 4, fontSizeMm: 4, atRoom: true, deeperTabMm: 12 });
    const { result } = renderHook(() => useTypeSection());
    expect(result.current.state.stemFixAction).toBeNull();
  });

  it('offers no move for a caption that fills a host which cannot grow', () => {
    setStyle({ ...exhausted });
    stem({ roomMm: 4, minRoomMm: 4, fontSizeMm: 4, atRoom: true });
    const { result } = renderHook(() => useTypeSection());
    expect(result.current.state.stemFixAction).toBeNull();
    expect(result.current.state.stemOtherCaptionFull).toBe(false);
    const before = useDesignerStore.getState().params;
    act(() => result.current.handlers.fixStem());
    expect(useDesignerStore.getState().params).toBe(before);
  });

  const measured = (minStemMm: number, nozzleSizeMm: number) => {
    useDesignerStore.setState({
      generation: {
        ...useDesignerStore.getState().generation,
        mesh: { typeStem: { minStemMm, fontSizeMm: 3 } },
      },
    } as never);
    const settings = useSettingsStore.getState().settings;
    useSettingsStore.setState({
      settings: { ...settings, printSettings: { ...settings.printSettings, nozzleSizeMm } },
    });
    return renderHook(() => useTypeSection()).result.current.state.stemWarning;
  };

  it('surfaces the worker measurement rather than recomputing it', () => {
    expect(measured(0.4, 0.4)?.minStemMm).toBe(0.4);
  });

  it('warns under two widths of the nozzle in the print settings', () => {
    expect(measured(0.9, 0.4)).toBeNull();
    expect(measured(0.9, 0.6)?.minPrintableStemMm).toBeCloseTo(1.2);
    expect(measured(0.5, 0.2)).toBeNull();
    expect(measured(0.3, 0.2)?.minPrintableStemMm).toBeCloseTo(0.4);
  });
});

describe('useTypeSection specimen', () => {
  beforeEach(() => {
    useDesignerStore.setState((s) => ({
      params: { ...DEFAULT_BIN_PARAMS },
      ui: { ...DEFAULT_UI_STATE },
      generation: { ...s.generation, mesh: null },
    }));
  });

  it("previews the design's own caption rather than a canned sample", () => {
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS, surfaceText: { walls: { front: 'M4 CAP SCREWS' } } },
    });
    expect(renderHook(() => useTypeSection()).result.current.state.specimenText).toBe(
      'M4 CAP SCREWS'
    );
  });

  it('falls back to a sample only while the design has nothing to say', () => {
    const { specimenText } = renderHook(() => useTypeSection()).result.current.state;
    expect(specimenText).toContain('\n');
  });

  it('reaches past surface text to a compartment caption', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        compartments: {
          ...DEFAULT_BIN_PARAMS.compartments,
          compartmentTexts: ['', 'WASHERS'],
        },
      },
    });
    expect(renderHook(() => useTypeSection()).result.current.state.specimenText).toBe('WASHERS');
  });
});

describe('useTypeSection stem fix naming', () => {
  beforeEach(() => {
    useDesignerStore.setState((s) => ({
      params: { ...DEFAULT_BIN_PARAMS },
      ui: { ...DEFAULT_UI_STATE },
      generation: { ...s.generation, mesh: null },
    }));
  });

  it('names the move it will make, so the button is not a blind "fix it"', () => {
    setStyle({ font: 'atkinson', autoTracking: false });
    expect(renderHook(() => useTypeSection()).result.current.state.stemFixAction).toBe('bold');

    setStyle({ font: 'barlow-condensed', autoTracking: false });
    expect(renderHook(() => useTypeSection()).result.current.state.stemFixAction).toBe('tracking');

    setStyle({ font: 'barlow-condensed', autoTracking: true });
    expect(renderHook(() => useTypeSection()).result.current.state.stemFixAction).toBe('size');
  });
});
