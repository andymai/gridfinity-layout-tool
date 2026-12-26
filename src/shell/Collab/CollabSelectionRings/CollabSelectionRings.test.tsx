import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render } from '@testing-library/react';
import { CollabSelectionRings } from './CollabSelectionRings';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';
import { useLayoutStore } from '@/core/store/layout';
import { STAGING_ID } from '@/core/constants';
import {
  binId as brandBinId,
  categoryId,
  gridUnits,
  heightUnits,
  layerId as brandLayerId,
  mm,
} from '@/core/types';

// Mock Liveblocks hooks
vi.mock('@/liveblocks.config', () => ({
  useOthers: vi.fn(() => []),
}));

vi.mock('@/shared/hooks', () => ({
  useResponsive: vi.fn(() => ({
    isMobile: false,
    isTablet: false,
    isDesktop: true,
    isTouchDevice: false,
    layoutMode: 'desktop' as const,
    viewportWidth: 1200,
    viewportHeight: 800,
    isLandscape: true,
  })),
}));

import { useOthers } from '@/liveblocks.config';
import { layoutCommands } from '@/test/layoutCommands';

describe('CollabSelectionRings', () => {
  beforeEach(() => {
    resetAllStores();
    vi.clearAllMocks();
  });

  it('renders without crashing', () => {
    render(<CollabSelectionRings />);
  });

  it('renders nothing when there are no other users', () => {
    vi.mocked(useOthers).mockReturnValue([]);
    const { container } = render(<CollabSelectionRings />);
    expect(container.firstChild).toBeNull();
  });

  it('renders nothing when no users have selections', () => {
    vi.mocked(useOthers).mockReturnValue([
      {
        connectionId: 1,
        presence: {
          cursor: { x: gridUnits(0.5), y: gridUnits(0.5) },
          name: 'User 1',
          color: '#ff0000',
          selectedBinIds: [],
          interaction: { type: 'idle' },
        },
      },
    ]);
    const { container } = render(<CollabSelectionRings />);
    expect(container.firstChild).toBeNull();
  });

  it('renders selection rings when users have selected bins', () => {
    const { addBin } = layoutCommands;
    const layerId = useLayoutStore.getState().layout.layers[0]?.id ?? brandLayerId('layer1');
    addBin({
      layerId,
      x: gridUnits(0),
      y: gridUnits(0),
      width: gridUnits(1),
      depth: gridUnits(1),
      height: heightUnits(3),
      category: categoryId('cat1'),
      label: '',
      notes: '',
    });

    const binId = useLayoutStore.getState().layout.bins[0]?.id || 'bin1';

    vi.mocked(useOthers).mockReturnValue([
      {
        connectionId: 1,
        presence: {
          cursor: { x: gridUnits(0.5), y: gridUnits(0.5) },
          name: 'User 1',
          color: '#ff0000',
          selectedBinIds: [binId],
          interaction: { type: 'idle' },
        },
      },
    ]);
    const { container } = render(<CollabSelectionRings />);
    expect(container.firstChild).not.toBeNull();
  });

  it('applies custom className', () => {
    const { addBin } = layoutCommands;
    const layerId = useLayoutStore.getState().layout.layers[0]?.id ?? brandLayerId('layer1');
    addBin({
      layerId,
      x: gridUnits(0),
      y: gridUnits(0),
      width: gridUnits(1),
      depth: gridUnits(1),
      height: heightUnits(3),
      category: categoryId('cat1'),
      label: '',
      notes: '',
    });

    const binId = useLayoutStore.getState().layout.bins[0]?.id || 'bin1';

    vi.mocked(useOthers).mockReturnValue([
      {
        connectionId: 1,
        presence: {
          cursor: { x: gridUnits(0.5), y: gridUnits(0.5) },
          name: 'User 1',
          color: '#ff0000',
          selectedBinIds: [binId],
          interaction: { type: 'idle' },
        },
      },
    ]);
    const { container } = render(<CollabSelectionRings className="custom-class" />);
    expect(container.querySelector('.custom-class')).toBeInTheDocument();
  });

  it('is aria-hidden for accessibility', () => {
    const { addBin } = layoutCommands;
    const layerId = useLayoutStore.getState().layout.layers[0]?.id ?? brandLayerId('layer1');
    addBin({
      layerId,
      x: gridUnits(0),
      y: gridUnits(0),
      width: gridUnits(1),
      depth: gridUnits(1),
      height: heightUnits(3),
      category: categoryId('cat1'),
      label: '',
      notes: '',
    });

    const binId = useLayoutStore.getState().layout.bins[0]?.id || 'bin1';

    vi.mocked(useOthers).mockReturnValue([
      {
        connectionId: 1,
        presence: {
          cursor: { x: gridUnits(0.5), y: gridUnits(0.5) },
          name: 'User 1',
          color: '#ff0000',
          selectedBinIds: [binId],
          interaction: { type: 'idle' },
        },
      },
    ]);
    const { container } = render(<CollabSelectionRings />);
    expect(container.querySelector('[aria-hidden="true"]')).toBeInTheDocument();
  });

  it('skips bins in staging layer', () => {
    const { addBin } = layoutCommands;
    addBin({
      layerId: STAGING_ID,
      x: gridUnits(0),
      y: gridUnits(0),
      width: gridUnits(1),
      depth: gridUnits(1),
      height: heightUnits(3),
      category: categoryId('cat1'),
      label: '',
      notes: '',
    });

    const binId = useLayoutStore.getState().layout.bins[0]?.id || 'bin1';

    vi.mocked(useOthers).mockReturnValue([
      {
        connectionId: 1,
        presence: {
          cursor: { x: gridUnits(0.5), y: gridUnits(0.5) },
          name: 'User 1',
          color: '#ff0000',
          selectedBinIds: [binId],
          interaction: { type: 'idle' },
        },
      },
    ]);
    const { container } = render(<CollabSelectionRings />);
    expect(container.firstChild).toBeNull();
  });

  // Cells are 32 px across, so a 21 mm row on a 42 mm grid is 16 px deep.
  it.each([
    { pitchY: 21, rows: 'repeat(8, 16px)' },
    { pitchY: undefined, rows: 'repeat(8, 32px)' },
  ])('lines a ring up with the rows of the grid at depth pitch $pitchY', ({ pitchY, rows }) => {
    useLayoutStore.setState({
      layout: createTestLayout({
        drawer: { width: gridUnits(6), depth: gridUnits(8), height: heightUnits(12) },
        bins: [
          createTestBin({
            id: brandBinId('bin'),
            x: gridUnits(1),
            y: gridUnits(1),
            width: gridUnits(2),
            depth: gridUnits(3),
          }),
        ],
        ...(pitchY !== undefined && { gridUnitMmY: mm(pitchY) }),
      }),
    });
    vi.mocked(useOthers).mockReturnValue([
      {
        connectionId: 1,
        presence: {
          cursor: null,
          name: 'User 1',
          color: '#ff0000',
          selectedBinIds: ['bin'],
          interaction: { type: 'idle' },
        },
      },
    ]);

    const { container } = render(<CollabSelectionRings />);

    const overlay = container.firstElementChild as HTMLElement;
    expect(overlay.style.gridTemplateColumns).toBe('repeat(6, 32px)');
    expect(overlay.style.gridTemplateRows).toBe(rows);
    expect((overlay.firstElementChild as HTMLElement).style.gridRow).toBe('5 / span 3');
  });
});
