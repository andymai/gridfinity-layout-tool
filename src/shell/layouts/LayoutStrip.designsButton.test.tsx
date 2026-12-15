import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { ok } from '@/core/result';
import { useSettingsStore } from '@/core/store/settings';
import { DesignsTrayButton } from '@/features/design-linking/components/DesignsTrayButton';
import type * as BinDesigner from '@/features/bin-designer';
import { resetAllStores } from '@/test/testUtils';
import { LayoutStrip } from '@/shell/layouts/LayoutStrip';

vi.mock('@/features/staging/components/Staging', () => ({
  Staging: ({ tabs }: { tabs?: ReactNode }) => <div data-testid="stash">{tabs}</div>,
}));
vi.mock('@/features/bin-designer', async (importOriginal) => ({
  ...(await importOriginal<typeof BinDesigner>()),
  listDesigns: () =>
    Promise.resolve(
      ok([
        {
          id: 'pen-cup',
          name: 'Pen cup',
          thumbnail: null,
          updatedAt: '2026-12-01T00:00:00.000Z',
        },
      ])
    ),
  isLayoutPlaceableDesign: () => true,
  designFootprint: () => ({ width: 1, depth: 1, height: 3 }),
}));

describe('LayoutStrip with the toolbar Designs button', () => {
  beforeEach(() => {
    resetAllStores();
  });

  it('opens the tray with the focus in its search field, and closes it again', async () => {
    render(
      <>
        <DesignsTrayButton narrow={false} />
        <LayoutStrip />
      </>
    );
    const button = screen.getByRole('button', { name: 'Designs' });
    expect(screen.getByTestId('stash')).toBeInTheDocument();

    fireEvent.click(button);

    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: 'Search designs' })).toHaveFocus()
    );
    expect(screen.getByRole('tab', { name: 'Designs' })).toHaveAttribute('aria-selected', 'true');

    fireEvent.click(button);

    expect(useSettingsStore.getState().settings.lastLayoutStripTab).toBe('stash');
    expect(screen.getByTestId('stash')).toBeInTheDocument();
    expect(button).toHaveAttribute('aria-pressed', 'false');
  });
});
