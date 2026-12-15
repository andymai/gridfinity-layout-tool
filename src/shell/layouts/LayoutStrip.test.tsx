import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { STAGING_ID } from '@/core/constants';
import { useInteractionStore } from '@/core/store/interaction';
import { useLayoutStore } from '@/core/store/layout';
import { useSettingsStore } from '@/core/store/settings';
import { binId, gridUnits, layoutId } from '@/core/types';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';
import { __resetRevealForTests, onRevealBin, revealBin } from '@/shared/events/revealBin';
import { LayoutStrip } from './LayoutStrip';

const stashReveals = vi.hoisted(() => [] as string[]);

vi.mock('@/features/staging/components/Staging', async () => {
  const { useEffect } = await import('react');
  const { onRevealBin } = await import('@/shared/events/revealBin');
  return {
    Staging: ({ tabs }: { tabs?: ReactNode }) => {
      useEffect(() => onRevealBin('stash', (id) => void stashReveals.push(id)), []);
      return <div data-testid="stash">{tabs}</div>;
    },
  };
});
vi.mock('@/features/design-linking/components/DesignsTray', () => ({
  DesignsTray: ({ tabs }: { tabs: ReactNode }) => <div data-testid="tray">{tabs}</div>,
}));

const tab = (name: string) => screen.getByRole('tab', { name: new RegExp(`^${name}`) });
const savedTab = () => useSettingsStore.getState().settings.lastLayoutStripTab;

function stash(count: number, id = 'open'): void {
  useLayoutStore.setState({
    activeLayoutId: layoutId(id),
    layout: createTestLayout({
      bins: Array.from({ length: count }, (_, i) =>
        createTestBin({ id: binId(`s${i}`), layerId: STAGING_ID })
      ),
    }),
  });
}

describe('LayoutStrip', () => {
  beforeEach(() => {
    resetAllStores();
    __resetRevealForTests();
    stashReveals.length = 0;
    stash(0);
  });

  it('opens on the stash, and remembers the Designs tab', async () => {
    render(<LayoutStrip />);
    expect(screen.getByTestId('stash')).toBeInTheDocument();
    fireEvent.click(tab('Designs'));
    expect(await screen.findByTestId('tray')).toBeInTheDocument();
    expect(savedTab()).toBe('designs');
  });

  it('opens on the tab it showed last', async () => {
    useSettingsStore.getState().updateSetting('lastLayoutStripTab', 'designs');
    render(<LayoutStrip />);
    expect(await screen.findByTestId('tray')).toBeInTheDocument();
    expect(tab('Designs')).toHaveAttribute('aria-selected', 'true');
  });

  it('shows the stash when a bin lands there, and counts its bins', async () => {
    useSettingsStore.getState().updateSetting('lastLayoutStripTab', 'designs');
    render(<LayoutStrip />);
    await screen.findByTestId('tray');
    act(() => stash(2));
    expect(screen.getByTestId('stash')).toBeInTheDocument();
    expect(savedTab()).toBe('stash');
    expect(tab('Stash')).toHaveTextContent('2');
  });

  it('stays on Designs when another layout opens with bins in its stash', async () => {
    useSettingsStore.getState().updateSetting('lastLayoutStripTab', 'designs');
    render(<LayoutStrip />);
    await screen.findByTestId('tray');
    act(() => stash(3, 'other'));
    expect(screen.getByTestId('tray')).toBeInTheDocument();
    expect(savedTab()).toBe('designs');
  });

  it('shows the stash while a bin is dragged, so it can take the bin', async () => {
    useSettingsStore.getState().updateSetting('lastLayoutStripTab', 'designs');
    render(<LayoutStrip />);
    await screen.findByTestId('tray');
    act(() => {
      useInteractionStore.getState().setInteraction({
        type: 'drag',
        binIds: [binId('a')],
        startCoord: { x: gridUnits(0), y: gridUnits(0) },
        currentCoord: { x: gridUnits(0), y: gridUnits(0) },
        valid: true,
        isOverGrid: true,
      });
    });
    expect(screen.getByTestId('stash')).toBeInTheDocument();
    expect(savedTab()).toBe('designs');
  });

  describe('when Find reveals a bin', () => {
    const openDesignsWithStashedBin = async () => {
      stash(1);
      useSettingsStore.getState().updateSetting('lastLayoutStripTab', 'designs');
      const grid = onRevealBin('grid', () => {});
      render(<LayoutStrip />);
      await screen.findByTestId('tray');
      return grid;
    };

    it('shows the stash for a stashed bin, and the stash reveals it', async () => {
      const stopGrid = await openDesignsWithStashedBin();
      act(() => revealBin(binId('s0')));
      expect(screen.getByTestId('stash')).toBeInTheDocument();
      expect(stashReveals).toEqual(['s0']);
      expect(savedTab()).toBe('stash');
      stopGrid();
    });

    it('stays on Designs for a bin that is not in the stash', async () => {
      const stopGrid = await openDesignsWithStashedBin();
      act(() => revealBin(binId('on-grid')));
      expect(screen.getByTestId('tray')).toBeInTheDocument();
      expect(stashReveals).toEqual([]);
      stopGrid();
    });
  });

  describe('focus', () => {
    it('keeps the focus on the selected tab when the tab changes', async () => {
      render(<LayoutStrip />);
      tab('Designs').focus();
      fireEvent.click(tab('Designs'));
      await screen.findByTestId('tray');
      expect(tab('Designs')).toHaveFocus();

      fireEvent.keyDown(screen.getByRole('tablist'), { key: 'ArrowLeft' });
      expect(screen.getByTestId('stash')).toBeInTheDocument();
      expect(tab('Stash')).toHaveFocus();
    });

    it('takes no focus when the focus left the tabs', async () => {
      useSettingsStore.getState().updateSetting('lastLayoutStripTab', 'designs');
      render(
        <>
          <LayoutStrip />
          <button type="button">Elsewhere</button>
        </>
      );
      await screen.findByTestId('tray');
      tab('Designs').focus();
      screen.getByRole('button', { name: 'Elsewhere' }).focus();
      screen.getByRole('button', { name: 'Elsewhere' }).blur();
      act(() => stash(1));
      expect(screen.getByTestId('stash')).toBeInTheDocument();
      expect(document.body).toHaveFocus();
    });

    it('takes no focus after a press on nothing that takes focus', async () => {
      useSettingsStore.getState().updateSetting('lastLayoutStripTab', 'designs');
      render(<LayoutStrip />);
      await screen.findByTestId('tray');
      tab('Designs').focus();
      tab('Designs').blur();
      await act(async () => {});
      act(() => stash(1));
      expect(screen.getByTestId('stash')).toBeInTheDocument();
      expect(document.body).toHaveFocus();
    });
  });
});
