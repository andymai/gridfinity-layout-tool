import { describe, it, expect, onTestFinished, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { CollabGridOverlay } from './CollabGridOverlay';

vi.mock('../CollabCursors', () => ({
  CollabCursors: () => <div data-testid="collab-cursors" />,
}));
const ghosts = vi.hoisted(() => ({ load: true }));
vi.mock('../CollabGhosts', () => ({
  CollabGhosts: () => {
    if (!ghosts.load) throw new Error('Failed to fetch dynamically imported module');
    return <div data-testid="collab-ghosts" />;
  },
}));
vi.mock('../CollabSelectionRings', () => ({
  CollabSelectionRings: () => <div data-testid="collab-selection-rings" />,
}));

describe('CollabGridOverlay', () => {
  it('renders the three grid-space overlays once their chunks resolve', async () => {
    render(<CollabGridOverlay />);

    expect(await screen.findByTestId('collab-selection-rings')).toBeInTheDocument();
    expect(screen.getByTestId('collab-ghosts')).toBeInTheDocument();
    expect(screen.getByTestId('collab-cursors')).toBeInTheDocument();
  });

  it('keeps the grid and the other two when one of them does not load', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    ghosts.load = false;
    onTestFinished(() => {
      ghosts.load = true;
      logged.mockRestore();
    });
    render(
      <div>
        grid
        <CollabGridOverlay />
      </div>
    );
    await waitFor(() => expect(logged).toHaveBeenCalled());
    expect(screen.getByText('grid')).toBeInTheDocument();
    expect(await screen.findByTestId('collab-selection-rings')).toBeInTheDocument();
    expect(await screen.findByTestId('collab-cursors')).toBeInTheDocument();
    expect(screen.queryByTestId('collab-ghosts')).not.toBeInTheDocument();
  });
});
