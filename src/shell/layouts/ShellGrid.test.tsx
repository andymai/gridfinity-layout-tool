import { describe, it, expect, onTestFinished, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { binId } from '@/core/types';
import { createTestBin } from '@/test/testUtils';
import type { ComponentProps } from 'react';
import type { Grid } from '@/features/grid-editor';
import { ShellGrid } from './ShellGrid';

type GridProps = ComponentProps<typeof Grid>;

vi.mock('@/features/grid-editor', () => ({
  Grid: ({
    shouldShowDrawTutorial,
    renderMobileToolbar,
    collabOverlay,
    renderSelectedBinAction,
    renderToolbarAction,
  }: GridProps) => (
    <div
      data-testid="grid"
      data-tutorial={String(shouldShowDrawTutorial)}
      data-has-toolbar={String(typeof renderMobileToolbar === 'function')}
      data-has-overlay={String(collabOverlay !== undefined)}
    >
      {renderSelectedBinAction?.(createTestBin({ id: binId('bin-1') }))}
      {renderToolbarAction?.(true)}
    </div>
  ),
}));
vi.mock('@/features/design-linking/components/DesignsTrayButton', () => ({
  DesignsTrayButton: ({ narrow }: { narrow: boolean }) => (
    <div data-testid="designs-button" data-narrow={String(narrow)} />
  ),
}));
const designButton = vi.hoisted(() => ({ loads: true }));
vi.mock('@/features/design-linking/components/BinDesignButton', () => ({
  BinDesignButton: ({ bin }: { bin: { id: string } }) => {
    if (!designButton.loads) throw new Error('Failed to fetch dynamically imported module');
    return <div data-testid="design-button">{bin.id}</div>;
  },
}));
vi.mock('@/shell/Collab/CollabGridOverlay', () => ({
  CollabGridOverlay: () => <div data-testid="collab-grid-overlay" />,
}));

describe('ShellGrid', () => {
  it('binds the shell slots onto Grid', () => {
    render(<ShellGrid shouldShowDrawTutorial />);

    const grid = screen.getByTestId('grid');
    expect(grid.dataset.tutorial).toBe('true');
    expect(grid.dataset.hasToolbar).toBe('true');
    expect(grid.dataset.hasOverlay).toBe('true');
  });

  it('puts the design button on the selected bin', async () => {
    render(<ShellGrid shouldShowDrawTutorial={false} />);

    expect((await screen.findByTestId('design-button')).textContent).toBe('bin-1');
  });

  it('keeps the grid when the design button does not load', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    designButton.loads = false;
    onTestFinished(() => {
      designButton.loads = true;
      logged.mockRestore();
    });
    render(<ShellGrid shouldShowDrawTutorial={false} />);

    await waitFor(() => expect(logged).toHaveBeenCalled());
    expect(screen.getByTestId('grid')).toBeInTheDocument();
    expect(screen.queryByTestId('design-button')).not.toBeInTheDocument();
  });

  it('puts the Designs button in the toolbar, with the toolbar narrow state', () => {
    render(<ShellGrid shouldShowDrawTutorial={false} />);

    expect(screen.getByTestId('designs-button').dataset.narrow).toBe('true');
  });
});
