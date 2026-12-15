import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { STAGING_ID } from '@/core/constants';
import { useInteractionStore } from '@/core/store/interaction';
import { useLayoutStore } from '@/core/store/layout';
import { useSettingsStore } from '@/core/store/settings';
import { binId, gridUnits, layoutId } from '@/core/types';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';
import { LayoutStrip } from './LayoutStrip';

vi.mock('@/features/staging/components/Staging', () => ({
  Staging: ({ tabs }: { tabs?: ReactNode }) => <div data-testid="stash">{tabs}</div>,
}));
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
});
