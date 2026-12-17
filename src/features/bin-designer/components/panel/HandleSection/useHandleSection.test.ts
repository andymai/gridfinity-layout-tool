import { describe, it, expect, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useHandleSection } from './useHandleSection';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import type { BinParams } from '@/features/bin-designer/types';
import { useSettingsStore, DEFAULT_SETTINGS } from '@/core/store/settings';

describe('useHandleSection', () => {
  beforeEach(() => {
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS },
    });
    // `linked` is a persisted user setting; reset the settings singleton so
    // state doesn't leak between tests, and clear the localStorage it writes
    // through so it can't bleed into other test files.
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS } });
    localStorage.clear();
  });

  it('returns disabled state by default', () => {
    const { result } = renderHook(() => useHandleSection());
    expect(result.current.state.handles.enabled).toBe(false);
  });

  it('toggleEnabled enables handles', () => {
    const { result } = renderHook(() => useHandleSection());

    act(() => {
      result.current.handlers.toggleEnabled();
    });

    expect(useDesignerStore.getState().params.handles.enabled).toBe(true);
  });

  it('toggleEnabled disables handles', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        handles: { ...DEFAULT_BIN_PARAMS.handles, enabled: true },
      },
    });

    const { result } = renderHook(() => useHandleSection());

    act(() => {
      result.current.handlers.toggleEnabled();
    });

    expect(useDesignerStore.getState().params.handles.enabled).toBe(false);
  });

  it('toggleSide enables a side', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        handles: {
          ...DEFAULT_BIN_PARAMS.handles,
          enabled: true,
          back: { ...DEFAULT_BIN_PARAMS.handles.back, enabled: false },
        },
      },
    });

    const { result } = renderHook(() => useHandleSection());

    act(() => {
      result.current.handlers.toggleSide('back');
    });

    expect(useDesignerStore.getState().params.handles.back.enabled).toBe(true);
  });

  it('toggleSide disables a side', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        handles: {
          ...DEFAULT_BIN_PARAMS.handles,
          enabled: true,
          front: { ...DEFAULT_BIN_PARAMS.handles.front, enabled: true },
        },
      },
    });

    const { result } = renderHook(() => useHandleSection());

    act(() => {
      result.current.handlers.toggleSide('front');
    });

    expect(useDesignerStore.getState().params.handles.front.enabled).toBe(false);
  });

  it('back side disabled when label tabs active', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        label: { ...DEFAULT_BIN_PARAMS.label, enabled: true },
        handles: {
          ...DEFAULT_BIN_PARAMS.handles,
          enabled: true,
          back: { ...DEFAULT_BIN_PARAMS.handles.back, enabled: false },
        },
      },
    });

    const { result } = renderHook(() => useHandleSection());

    expect(result.current.state.isBackDisabled).toBe(true);

    // toggleSide should be a no-op for back
    act(() => {
      result.current.handlers.toggleSide('back');
    });

    expect(useDesignerStore.getState().params.handles.back.enabled).toBe(false);
  });

  it('reports the slotted wall pair and refuses to toggle it', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        style: 'slotted',
        slotConfig: {
          ...DEFAULT_BIN_PARAMS.slotConfig,
          x: { enabled: true, pitch: 20 },
          y: { enabled: false, pitch: 20 },
        },
        handles: {
          ...DEFAULT_BIN_PARAMS.handles,
          enabled: true,
          front: { ...DEFAULT_BIN_PARAMS.handles.front, enabled: false },
          left: { ...DEFAULT_BIN_PARAMS.handles.left, enabled: false },
        },
      },
    });

    const { result } = renderHook(() => useHandleSection());

    expect([...result.current.state.slottedSides].sort()).toEqual(['left', 'right']);

    act(() => {
      result.current.handlers.toggleSide('left');
    });
    expect(useDesignerStore.getState().params.handles.left.enabled).toBe(false);

    act(() => {
      result.current.handlers.toggleSide('front');
    });
    expect(useDesignerStore.getState().params.handles.front.enabled).toBe(true);
  });

  it('drops a stored slotted side from activeSides', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        style: 'slotted',
        slotConfig: {
          ...DEFAULT_BIN_PARAMS.slotConfig,
          x: { enabled: false, pitch: 20 },
          y: { enabled: true, pitch: 20 },
        },
        handles: {
          ...DEFAULT_BIN_PARAMS.handles,
          enabled: true,
          front: { ...DEFAULT_BIN_PARAMS.handles.front, enabled: true },
          left: { ...DEFAULT_BIN_PARAMS.handles.left, enabled: true },
          right: { ...DEFAULT_BIN_PARAMS.handles.right, enabled: false },
        },
      },
    });

    const { result } = renderHook(() => useHandleSection());

    expect(result.current.state.activeSides).toEqual(['left']);
  });

  it('leaves every side usable on a non-slotted bin', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        handles: { ...DEFAULT_BIN_PARAMS.handles, enabled: true },
      },
    });

    const { result } = renderHook(() => useHandleSection());
    expect(result.current.state.slottedSides.size).toBe(0);
  });

  it('setWidth updates handle width', () => {
    const { result } = renderHook(() => useHandleSection());

    act(() => {
      result.current.handlers.setWidth(50);
    });

    expect(useDesignerStore.getState().params.handles.width).toBe(50);
  });

  it('setHeight updates handle height', () => {
    const { result } = renderHook(() => useHandleSection());

    act(() => {
      result.current.handlers.setHeight(20);
    });

    expect(useDesignerStore.getState().params.handles.height).toBe(20);
  });

  it('setCornerRadius updates corner radius', () => {
    const { result } = renderHook(() => useHandleSection());

    act(() => {
      result.current.handlers.setCornerRadius(5);
    });

    expect(useDesignerStore.getState().params.handles.cornerRadius).toBe(5);
  });

  it('summary reflects only enabled sides', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        handles: {
          ...DEFAULT_BIN_PARAMS.handles,
          enabled: true,
          front: { ...DEFAULT_BIN_PARAMS.handles.front, enabled: true },
          back: { ...DEFAULT_BIN_PARAMS.handles.back, enabled: false },
          left: { ...DEFAULT_BIN_PARAMS.handles.left, enabled: true },
          right: { ...DEFAULT_BIN_PARAMS.handles.right, enabled: false },
        },
      },
    });

    const { result } = renderHook(() => useHandleSection());
    const summary = result.current.meta.summary ?? '';
    expect(summary).toContain('Front');
    expect(summary).toContain('Left');
    expect(summary).not.toContain('Back');
    expect(summary).not.toContain('Right');
  });

  it('computes handleWidthMm from bin width and wall thickness', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        handles: { ...DEFAULT_BIN_PARAMS.handles, enabled: true, width: 50 },
      },
    });

    const { result } = renderHook(() => useHandleSection());
    expect(result.current.state.handleWidthMm).toBeGreaterThan(0);
  });

  it('summary is undefined when handles disabled', () => {
    const { result } = renderHook(() => useHandleSection());
    expect(result.current.meta.summary).toBeUndefined();
  });

  it('summary lists active sides with depth', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        handles: {
          ...DEFAULT_BIN_PARAMS.handles,
          enabled: true,
          height: 20,
        },
      },
    });

    const { result } = renderHook(() => useHandleSection());
    expect(result.current.meta.summary).toContain('20');
  });

  it('returns null handleWidthMm on polygon bins to avoid misleading mm preview', () => {
    // AABB-based mm preview would misrepresent the actual polygon-edge span
    // (e.g. 61mm shown vs 40mm generated on a 3×3 L front).
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        cellMask: {
          cols: 6,
          rows: 6,
          cells: [
            1, 1, 1, 1, 0, 0, 1, 1, 1, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1,
            1, 1, 1, 1, 1, 1, 1,
          ],
        },
        handles: {
          ...DEFAULT_BIN_PARAMS.handles,
          enabled: true,
          front: { ...DEFAULT_BIN_PARAMS.handles.front, enabled: true },
        },
      },
    });

    const { result } = renderHook(() => useHandleSection());
    expect(result.current.state.handleWidthMm).toBeNull();
  });

  describe('linked state persistence', () => {
    it('starts in linked mode by default', () => {
      const { result } = renderHook(() => useHandleSection());
      expect(result.current.state.linked).toBe(true);
    });

    it('persists linked toggle to user settings', () => {
      const { result } = renderHook(() => useHandleSection());

      act(() => {
        result.current.handlers.toggleLinked();
      });

      expect(result.current.state.linked).toBe(false);
      expect(useSettingsStore.getState().settings.handlesLinked).toBe(false);
    });

    it('reads persisted linked state on a fresh mount', () => {
      useSettingsStore.setState({
        settings: { ...DEFAULT_SETTINGS, handlesLinked: false },
      });

      const { result } = renderHook(() => useHandleSection());
      expect(result.current.state.linked).toBe(false);
    });
  });

  it('hides Interior toggle on polygon bins even when compartments exist', () => {
    // Previously-configured compartments stay on the params when switching to
    // a custom shape; the generator skips interior handles on polygon bins, so
    // the toggle must hide to prevent a silent no-op.
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        compartments: { ...DEFAULT_BIN_PARAMS.compartments, cols: 2, rows: 2, cells: [0, 1, 2, 3] },
        cellMask: {
          cols: 6,
          rows: 6,
          cells: [
            1, 1, 1, 1, 0, 0, 1, 1, 1, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1,
            1, 1, 1, 1, 1, 1, 1,
          ],
        },
      },
    });

    const { result } = renderHook(() => useHandleSection());
    expect(result.current.state.hasCompartments).toBe(false);
  });

  it('measures the handle over a wall that an overhang makes longer', () => {
    const { result } = renderHook(() => useHandleSection());
    const handles = { ...DEFAULT_BIN_PARAMS.handles, enabled: true };
    const widthOf = (params: Partial<BinParams>): number | null => {
      act(() => {
        useDesignerStore.setState({ params: { ...DEFAULT_BIN_PARAMS, handles, ...params } });
      });
      return result.current.state.handleWidthMm;
    };
    const sides = { left: 0, right: 42, front: 0, back: 42 };
    expect(widthOf({ overhang: sides })).toBe(widthOf({ width: 3, depth: 3 }));
  });
});
