import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { Exchange, PreparedCall } from '@/agent/client/session';
import { PROPOSE_APPEARANCE_CHANGES } from '@/agent/contract';
import { useHalfGridModeStore, useLayoutStore, useSettingsStore } from '@/core/store';
import { binId, gridUnits } from '@/core/types';
import { createTestBin, createTestLayout } from '@/test/testUtils';
import { setAppearancePreview, shownAppearance } from '@/shared/hooks/appearancePreview';
import { useAskAiDecisions } from '../store/askAiDecisions';
import { prepareAppearanceCall } from '../utils/appearanceCalls';
import { useChangePreview } from './useChangePreview';

const plateChange: PreparedCall = {
  id: 'toolu_b',
  kind: 'change',
  title: 'Add magnets',
  preview: null,
  data: { tool: 'baseplate', input: {}, layoutId: 'desk', changes: [], params: {} },
  unavailable: false,
};

const layoutChange: PreparedCall = {
  id: 'toolu_l',
  kind: 'change',
  title: 'Add a bin',
  preview: null,
  data: { input: {}, layoutId: 'desk' },
  unavailable: false,
};

const exchange = (state: 'asking' | 'sending' | null, call = plateChange): Exchange =>
  ({
    id: 1,
    question: 'Magnets?',
    page: 'app/baseplate',
    status: state === null ? 'done' : 'asking',
    request: state === null ? null : { pending: {}, messages: [], calls: [call], state },
  }) as unknown as Exchange;

const adapter = () => ({
  place: () => 'app/baseplate',
  openDesign: () => null,
  preview: vi.fn(),
  clearPreview: vi.fn(),
});

beforeEach(() => useAskAiDecisions.setState({ decisions: {} }));

describe('useChangePreview', () => {
  it('shows a waiting change in its own tool, through Apply, and ends with the wait', () => {
    const tool = adapter();
    const { rerender } = renderHook(
      ({ exchanges }) => useChangePreview(exchanges, tool, 'baseplate'),
      { initialProps: { exchanges: [exchange('asking')] } }
    );
    expect(tool.preview).toHaveBeenCalledWith(plateChange);
    rerender({ exchanges: [exchange('sending')] });
    expect(tool.clearPreview).not.toHaveBeenCalled();
    rerender({ exchanges: [exchange(null)] });
    expect(tool.clearPreview).toHaveBeenCalledOnce();
  });

  it('ends a baseplate preview at the write, while the result still waits', () => {
    const tool = adapter();
    const { rerender } = renderHook(() =>
      useChangePreview([exchange('sending')], tool, 'baseplate')
    );
    expect(tool.preview).toHaveBeenCalledOnce();
    useAskAiDecisions.getState().record('toolu_b', { outcome: 'applied', summary: 'Add magnets' });
    rerender();
    expect(tool.clearPreview).toHaveBeenCalledOnce();
  });

  it('shows a layout change while its card asks, and ends it with the answer', () => {
    const tool = adapter();
    const { rerender } = renderHook(
      ({ exchanges }) => useChangePreview(exchanges, tool, 'layout'),
      { initialProps: { exchanges: [exchange('asking', layoutChange)] } }
    );
    expect(tool.preview).toHaveBeenCalledWith(layoutChange);
    rerender({ exchanges: [exchange('sending', layoutChange)] });
    expect(tool.clearPreview).toHaveBeenCalledOnce();

    const late = adapter();
    renderHook(() => useChangePreview([exchange('sending', layoutChange)], late, 'layout'));
    expect(late.preview).not.toHaveBeenCalled();
  });

  it('leaves an applied design change to the design preview, also after a remount', () => {
    const designChange: PreparedCall = { ...layoutChange, id: 'toolu_d', data: { tool: 'design' } };
    const tool = adapter();
    const { rerender } = renderHook(
      ({ exchanges }) => useChangePreview(exchanges, tool, 'designer'),
      { initialProps: { exchanges: [exchange('asking', designChange)] } }
    );
    expect(tool.preview).toHaveBeenCalledOnce();
    rerender({ exchanges: [exchange('sending', designChange)] });
    expect(tool.clearPreview).not.toHaveBeenCalled();
    useAskAiDecisions.getState().record('toolu_d', { outcome: 'applied', summary: 'Taller' });
    rerender({ exchanges: [exchange('sending', designChange)] });
    expect(tool.clearPreview).toHaveBeenCalledOnce();

    const reopened = adapter();
    renderHook(() => useChangePreview([exchange('sending', designChange)], reopened, 'designer'));
    expect(reopened.preview).not.toHaveBeenCalled();
  });

  it('shows no preview of a rename in any tool', () => {
    const rename: PreparedCall = {
      ...layoutChange,
      id: 'toolu_r',
      data: { tool: 'rename', input: {}, rename: null },
    };
    for (const mode of ['layout', 'designer', 'baseplate'] as const) {
      const tool = adapter();
      renderHook(() => useChangePreview([exchange('asking', rename)], tool, mode));
      expect(tool.preview).not.toHaveBeenCalled();
    }
  });

  it('shows no preview of new designs in any tool', () => {
    const designs: PreparedCall = {
      ...layoutChange,
      id: 'toolu_n',
      data: { tool: 'binDesigns', input: {}, layoutId: 'desk', designs: [], left: 0, key: 'plan' },
    };
    for (const mode of ['layout', 'designer', 'baseplate'] as const) {
      const tool = adapter();
      renderHook(() => useChangePreview([exchange('asking', designs)], tool, mode));
      expect(tool.preview).not.toHaveBeenCalled();
    }
  });

  it('shows no preview of an export in any tool', () => {
    const exported: PreparedCall = {
      ...layoutChange,
      id: 'toolu_e',
      data: { tool: 'export', input: {}, designId: 'd1', session: 1, export: null },
    };
    for (const mode of ['layout', 'designer', 'baseplate'] as const) {
      const tool = adapter();
      renderHook(() => useChangePreview([exchange('asking', exported)], tool, mode));
      expect(tool.preview).not.toHaveBeenCalled();
    }
  });

  it("shows nothing in another tool, and ends at once on Don't apply", () => {
    const other = adapter();
    renderHook(() => useChangePreview([exchange('asking')], other, 'layout'));
    expect(other.preview).not.toHaveBeenCalled();

    const tool = adapter();
    const { rerender } = renderHook(() =>
      useChangePreview([exchange('asking')], tool, 'baseplate')
    );
    expect(tool.preview).toHaveBeenCalledOnce();
    useAskAiDecisions.getState().record('toolu_b', { outcome: 'declined', summary: 'Add magnets' });
    rerender();
    expect(tool.clearPreview).toHaveBeenCalledOnce();
  });

  describe('an appearance change', () => {
    const lighter = (id = 'toolu_a'): PreparedCall =>
      prepareAppearanceCall({
        id,
        name: PROPOSE_APPEARANCE_CHANGES,
        input: { summary: 'Light', set: [{ path: 'theme', value: 'light' }] },
      });

    beforeEach(() => {
      setAppearancePreview(null);
      useSettingsStore.getState().updateSetting('theme', 'dark');
    });

    afterEach(() => {
      setAppearancePreview(null);
      useSettingsStore.getState().resetSettingKeys(['theme', 'accentColor', 'uiDensity']);
    });

    it('shows in any tool, past the tool adapter, until the wait ends', () => {
      const tool = adapter();
      const change = lighter();
      const { rerender } = renderHook(
        ({ exchanges }) => useChangePreview(exchanges, tool, 'layout'),
        { initialProps: { exchanges: [exchange('asking', change)] } }
      );
      expect(tool.preview).not.toHaveBeenCalled();
      expect(shownAppearance('theme')).toBe('light');
      expect(useSettingsStore.getState().settings.theme).toBe('dark');
      rerender({ exchanges: [exchange(null, change)] });
      expect(shownAppearance('theme')).toBe('dark');
    });

    it("ends at once on Don't apply", () => {
      const change = lighter();
      const { rerender } = renderHook(() =>
        useChangePreview([exchange('asking', change)], adapter(), 'designer')
      );
      expect(shownAppearance('theme')).toBe('light');
      useAskAiDecisions.setState({
        decisions: { toolu_a: { outcome: 'declined', summary: 'Light' } },
      });
      rerender();
      expect(shownAppearance('theme')).toBe('dark');
    });

    it('ends when the reader picks the saved value again', () => {
      renderHook(() =>
        useChangePreview([exchange('asking', lighter('toolu_p'))], adapter(), 'layout')
      );
      expect(shownAppearance('theme')).toBe('light');
      useSettingsStore.getState().updateSetting('theme', 'dark');
      expect(shownAppearance('theme')).toBe('dark');
    });

    it('keeps showing when the reader picks the saved value of another setting', () => {
      renderHook(() =>
        useChangePreview([exchange('asking', lighter('toolu_o'))], adapter(), 'layout')
      );
      const { defaultHeightUnitMm } = useSettingsStore.getState().settings;
      useSettingsStore.getState().updateSetting('defaultHeightUnitMm', defaultHeightUnitMm);
      expect(shownAppearance('theme')).toBe('light');
    });

    it('ends for good at a hand edit, so the reader sees what they picked', () => {
      const tool = adapter();
      const { rerender } = renderHook(
        ({ exchanges }) => useChangePreview(exchanges, tool, 'layout'),
        { initialProps: { exchanges: [exchange('asking', lighter('toolu_h'))] } }
      );
      expect(shownAppearance('theme')).toBe('light');
      useSettingsStore.getState().updateSetting('accentColor', 'rose');
      expect(shownAppearance('theme')).toBe('dark');
      // A new copy of the same call, as a chat update can make.
      rerender({ exchanges: [exchange('asking', lighter('toolu_h'))] });
      expect(shownAppearance('theme')).toBe('dark');
      expect(shownAppearance('accentColor')).toBe('rose');
    });

    it('ends when a bin takes a half-unit size, which refuses the turn-off that it holds', () => {
      const kept = useLayoutStore.getState().layout;
      const binsOf = (width: number) =>
        useLayoutStore.setState({
          layout: createTestLayout({
            bins: [createTestBin({ id: binId('b1'), width: gridUnits(width) })],
          }),
        });
      useHalfGridModeStore.getState().setHalfGridMode(true);
      binsOf(1);
      try {
        const change = prepareAppearanceCall({
          id: 'toolu_hg',
          name: PROPOSE_APPEARANCE_CHANGES,
          input: {
            summary: 'Light, whole units',
            set: [
              { path: 'theme', value: 'light' },
              { path: 'halfGridMode', value: false },
            ],
          },
        });
        renderHook(() => useChangePreview([exchange('asking', change)], adapter(), 'layout'));
        expect(shownAppearance('theme')).toBe('light');
        binsOf(1.5);
        expect(shownAppearance('theme')).toBe('dark');
        binsOf(1);
        expect(shownAppearance('theme')).toBe('light');
      } finally {
        useHalfGridModeStore.getState().setHalfGridMode(false);
        useLayoutStore.setState({ layout: kept });
      }
    });

    it('ends for good when the reader switches half-grid mode by hand', () => {
      useHalfGridModeStore.getState().setHalfGridMode(false);
      try {
        const change = () =>
          prepareAppearanceCall({
            id: 'toolu_hm',
            name: PROPOSE_APPEARANCE_CHANGES,
            input: {
              summary: 'Light, half units',
              set: [
                { path: 'theme', value: 'light' },
                { path: 'halfGridMode', value: true },
              ],
            },
          });
        const { rerender } = renderHook(
          ({ exchanges }) => useChangePreview(exchanges, adapter(), 'layout'),
          { initialProps: { exchanges: [exchange('asking', change())] } }
        );
        expect(shownAppearance('theme')).toBe('light');
        useHalfGridModeStore.getState().setHalfGridMode(true);
        expect(shownAppearance('theme')).toBe('dark');
        rerender({ exchanges: [exchange('asking', change())] });
        expect(shownAppearance('theme')).toBe('dark');
      } finally {
        useHalfGridModeStore.getState().setHalfGridMode(false);
      }
    });

    it('ends at a hand edit of a catalog setting that it does not preview', () => {
      renderHook(() =>
        useChangePreview([exchange('asking', lighter('toolu_d'))], adapter(), 'layout')
      );
      expect(shownAppearance('theme')).toBe('light');
      useSettingsStore.getState().updateSetting('uiDensity', 'comfortable');
      expect(shownAppearance('theme')).toBe('dark');
    });
  });
});
