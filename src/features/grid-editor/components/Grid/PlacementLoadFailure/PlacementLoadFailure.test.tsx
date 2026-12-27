import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useInteractionStore } from '@/core/store';
import { gridUnits, heightUnits, layoutId } from '@/core/types';
import { resetAllStores } from '@/test/testUtils';
import { PlacementLoadFailure } from './PlacementLoadFailure';

const placement = () => useInteractionStore.getState().placement;

describe('PlacementLoadFailure', () => {
  beforeEach(() => {
    resetAllStores();
    useInteractionStore
      .getState()
      .startPlacement(
        { source: 'tray', name: 'Tray', height: heightUnits(3), layoutId: layoutId('here') },
        { x: gridUnits(0), y: gridUnits(0), width: gridUnits(1), depth: gridUnits(1) },
        { drag: true }
      );
  });
  afterEach(() => resetAllStores());

  it('waits for no release, so the end of a card drag leaves the message up', () => {
    expect(placement()?.drag).toBe(true);
    render(<PlacementLoadFailure />);
    expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument();
    expect(placement()).not.toBeNull();
    expect(placement()?.drag).toBeUndefined();
  });

  it('ends placement when the message is closed', async () => {
    render(<PlacementLoadFailure />);
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(placement()).toBeNull();
  });
});
