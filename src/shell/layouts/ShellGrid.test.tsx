import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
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
vi.mock('@/features/design-linking/components/BinDesignButton', () => ({
  BinDesignButton: ({ bin }: { bin: { id: string } }) => (
    <div data-testid="design-button">{bin.id}</div>
  ),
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

  it('puts the Designs button in the toolbar, with the toolbar narrow state', () => {
    render(<ShellGrid shouldShowDrawTutorial={false} />);

    expect(screen.getByTestId('designs-button').dataset.narrow).toBe('true');
  });
});
