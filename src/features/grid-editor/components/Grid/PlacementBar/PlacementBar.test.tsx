import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import type * as SharedHooks from '@/shared/hooks';
import { fireEvent, render, screen } from '@testing-library/react';
import { STAGING_ID, createDefaultLayout } from '@/core/constants';
import { useInteractionStore, useLayoutStore, useSelectionStore } from '@/core/store';
import type { PlacementGhost } from '@/core/store/interaction';
import { binId, categoryId, gridUnits, heightUnits, layerId } from '@/core/types';
import type { Bin } from '@/core/types';
import { resetAllStores } from '@/test/testUtils';
import { PlacementBar } from './PlacementBar';

const touch = vi.hoisted(() => ({ value: false }));

vi.mock('@/shared/hooks', async (importOriginal) => {
  const actual = await importOriginal<typeof SharedHooks>();
  return {
    ...actual,
    useResponsive: () => ({ ...actual.useResponsive(), isTouchDevice: touch.value }),
  };
});

const LAYER = layerId('layer-1');

function bin(id: string, x: number, layer = LAYER): Bin {
  return {
    id: binId(id),
    layerId: layer,
    x: gridUnits(x),
    y: gridUnits(0),
    width: gridUnits(1),
    depth: gridUnits(1),
    height: heightUnits(3),
    category: categoryId('cat'),
    label: 'Screws',
    notes: '',
  };
}

function ghost(x: number, width = 1): PlacementGhost {
  return { x: gridUnits(x), y: gridUnits(0), width: gridUnits(width), depth: gridUnits(1) };
}

const status = () => screen.getByRole('status');

describe('PlacementBar', () => {
  beforeEach(() => {
    touch.value = false;
    resetAllStores();
    const base = createDefaultLayout();
    useLayoutStore.setState({
      layout: {
        ...base,
        drawer: { ...base.drawer, width: gridUnits(4), depth: gridUnits(2) },
        layers: [{ id: LAYER, name: 'Layer 1', height: heightUnits(3) }],
        bins: [bin('screws', 0), bin('sent', 0, STAGING_ID)],
      },
    });
    useSelectionStore.setState({ activeLayerId: LAYER });
    useInteractionStore.getState().startPlacement(
      {
        source: 'designer',
        layoutId: null,
        name: 'Deep tray',
        height: heightUnits(3),
        stashedBinId: binId('sent'),
      },
      ghost(1, 2)
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('names the design and says that Esc leaves a waiting bin in the stash', () => {
    render(<PlacementBar />);
    expect(screen.getByRole('toolbar', { name: 'Placing "Deep tray"' })).toBeInTheDocument();
    expect(status()).toHaveTextContent('Click to place · R rotates · Esc leaves it in the stash');
  });

  it('says that a release places the bin during a drag, on touch too', () => {
    touch.value = true;
    useInteractionStore
      .getState()
      .startPlacement(
        { source: 'tray', layoutId: null, name: 'Deep tray', height: heightUnits(3) },
        ghost(1, 2),
        { drag: true }
      );
    render(<PlacementBar />);
    expect(status()).toHaveTextContent('Release to place · R rotates · Esc cancels');
  });

  describe('over a bin with no design during a drag', () => {
    beforeEach(() => {
      useLayoutStore.setState((s) => ({
        layout: { ...s.layout, bins: [...s.layout.bins, bin('plain', 3)] },
      }));
      useInteractionStore
        .getState()
        .startPlacement(
          { source: 'tray', layoutId: null, name: 'Deep tray', height: heightUnits(3) },
          ghost(1, 2),
          { drag: true }
        );
    });

    it('says that a release links a bin of the design size', () => {
      useInteractionStore.getState().setPlacementLink({ binId: binId('plain'), fits: true });
      render(<PlacementBar />);
      expect(status()).toHaveTextContent('Release to link this bin to "Deep tray"');
      expect(status()).not.toHaveClass('text-error');
    });

    it('says why a bin of another size cannot link', () => {
      useInteractionStore.getState().setPlacementLink({ binId: binId('plain'), fits: false });
      render(<PlacementBar />);
      expect(status()).toHaveTextContent(
        'Only a 2×1 bin can link to "Deep tray". This bin is 1×1.'
      );
      expect(status()).toHaveClass('text-error');
    });
  });

  it('counts the bins placed and drops the stash note once the sent bin is out', () => {
    useLayoutStore.setState((s) => ({
      layout: {
        ...s.layout,
        bins: s.layout.bins.map((b) =>
          b.id === 'sent' ? { ...b, layerId: LAYER, x: gridUnits(3) } : b
        ),
      },
    }));
    useInteractionStore.getState().recordPlacementDrop(binId('sent'), ghost(1));
    render(<PlacementBar />);
    expect(screen.getByText('Placed: 1')).toBeInTheDocument();
    expect(status()).toHaveTextContent('Click to place · R rotates · Esc finishes');
  });

  it('shows no error while the ghost rests on the bin it just placed', () => {
    useLayoutStore.setState((s) => ({
      layout: {
        ...s.layout,
        bins: s.layout.bins.map((b) =>
          b.id === 'sent' ? { ...b, layerId: LAYER, x: gridUnits(1), width: gridUnits(2) } : b
        ),
      },
    }));
    useInteractionStore.getState().recordPlacementDrop(binId('sent'), ghost(1, 2));
    render(<PlacementBar />);
    expect(status()).not.toHaveClass('text-error');
    expect(status()).toHaveTextContent('Click to place · R rotates · Esc finishes');
  });

  it('says why the ghost cannot go where it stands', () => {
    useInteractionStore.getState().setPlacementGhost(ghost(0));
    render(<PlacementBar />);
    expect(status()).toHaveClass('text-error');
    expect(status()).not.toHaveTextContent('Click to place');
  });

  it('rotates the ghost and ends placement from its buttons', () => {
    render(<PlacementBar />);
    fireEvent.click(screen.getByRole('button', { name: 'Rotate' }));
    expect(useInteractionStore.getState().placement?.ghost).toMatchObject({ width: 1, depth: 2 });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(useInteractionStore.getState().placement).toBeNull();
  });

  it('shows no Place button where a click places', () => {
    expect(render(<PlacementBar />).queryByRole('button', { name: 'Place' })).toBeNull();
  });

  it('shows Place on a touch laptop, where a touch press only moves the ghost', () => {
    const media = window.matchMedia;
    vi.spyOn(window, 'matchMedia').mockImplementation((query) =>
      Object.assign(media(query), { matches: query === '(any-pointer: coarse)' })
    );
    render(<PlacementBar />);
    expect(screen.getByRole('button', { name: 'Place' })).toBeInTheDocument();
    expect(status()).toHaveTextContent('Click to place');
  });

  it('places the bin from the Place button on touch', () => {
    touch.value = true;
    render(<PlacementBar />);
    expect(status()).toHaveTextContent('Drag it into place, then tap Place');
    fireEvent.click(screen.getByRole('button', { name: 'Place' }));
    const sent = useLayoutStore.getState().layout.bins.find((b) => b.id === 'sent');
    expect(sent).toMatchObject({ layerId: LAYER, x: 1, width: 2 });
  });
});
