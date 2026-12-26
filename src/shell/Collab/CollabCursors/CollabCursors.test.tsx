import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { CollabCursors } from './CollabCursors';
import { createTestLayout, resetAllStores } from '@/test/testUtils';
import { useLayoutStore } from '@/core/store/layout';
import { gridUnits, heightUnits, mm } from '@/core/types';

// Mock Liveblocks hooks
vi.mock('@/liveblocks.config', () => ({
  useOthers: vi.fn(() => []),
}));

// Mock child components
vi.mock('../CollabCursor', () => ({
  CollabCursor: ({
    presence,
    position,
  }: {
    presence: { name: string };
    position: { x: number; y: number };
  }) => (
    <div data-testid="collab-cursor" data-position={`${position.x},${position.y}`}>
      {presence.name}
    </div>
  ),
}));

vi.mock('@/shared/hooks/useInterpolatedPresence', () => ({
  useInterpolatedPresence: vi.fn(() => new Map()),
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

// Mock translation
vi.mock('@/i18n', () => ({
  useTranslation: () => (key: string, params?: Record<string, string | number>) => {
    if (key === 'collab.cursors.viewing') {
      return `Viewing with ${params?.count ?? 0} others`;
    }
    return key;
  },
}));

import { useOthers } from '@/liveblocks.config';
import { useInterpolatedPresence } from '@/shared/hooks/useInterpolatedPresence';

describe('CollabCursors', () => {
  beforeEach(() => {
    resetAllStores();
    vi.clearAllMocks();
  });

  it('renders without crashing', () => {
    render(<CollabCursors />);
  });

  it('renders nothing when there are no other users', () => {
    vi.mocked(useOthers).mockReturnValue([]);
    vi.mocked(useInterpolatedPresence).mockReturnValue(new Map());

    const { container } = render(<CollabCursors />);
    expect(container.firstChild).toBeNull();
  });

  it('renders nothing when no interpolated positions exist', () => {
    vi.mocked(useOthers).mockReturnValue([
      {
        connectionId: 1,
        presence: {
          cursor: { x: gridUnits(0.5), y: gridUnits(0.5) },
          name: 'User 1',
          color: '#ff0000',
          interaction: { type: 'idle' },
        },
      },
    ]);
    vi.mocked(useInterpolatedPresence).mockReturnValue(new Map());

    const { container } = render(<CollabCursors />);
    expect(container.firstChild).toBeNull();
  });

  it('renders cursors for users with interpolated positions', () => {
    vi.mocked(useOthers).mockReturnValue([
      {
        connectionId: 1,
        presence: {
          cursor: { x: gridUnits(0.5), y: gridUnits(0.5) },
          name: 'User 1',
          color: '#ff0000',
          interaction: { type: 'idle' },
        },
      },
    ]);
    vi.mocked(useInterpolatedPresence).mockReturnValue(
      new Map([[1, { x: 100, y: 200, isVisible: true, opacity: 1 }]])
    );

    render(<CollabCursors />);
    expect(screen.getByTestId('collab-cursor')).toBeInTheDocument();
    expect(screen.getByText('User 1')).toBeInTheDocument();
  });

  it('renders multiple cursors', () => {
    vi.mocked(useOthers).mockReturnValue([
      {
        connectionId: 1,
        presence: {
          cursor: { x: gridUnits(0.5), y: gridUnits(0.5) },
          name: 'User 1',
          color: '#ff0000',
          interaction: { type: 'idle' },
        },
      },
      {
        connectionId: 2,
        presence: {
          cursor: { x: gridUnits(0.3), y: gridUnits(0.7) },
          name: 'User 2',
          color: '#00ff00',
          interaction: { type: 'idle' },
        },
      },
    ]);
    vi.mocked(useInterpolatedPresence).mockReturnValue(
      new Map([
        [1, { x: 100, y: 200, isVisible: true, opacity: 1 }],
        [2, { x: 150, y: 250, isVisible: true, opacity: 1 }],
      ])
    );

    render(<CollabCursors />);
    const cursors = screen.getAllByTestId('collab-cursor');
    expect(cursors).toHaveLength(2);
    expect(screen.getByText('User 1')).toBeInTheDocument();
    expect(screen.getByText('User 2')).toBeInTheDocument();
  });

  it('applies custom className', () => {
    vi.mocked(useOthers).mockReturnValue([
      {
        connectionId: 1,
        presence: {
          cursor: { x: gridUnits(0.5), y: gridUnits(0.5) },
          name: 'User 1',
          color: '#ff0000',
          interaction: { type: 'idle' },
        },
      },
    ]);
    vi.mocked(useInterpolatedPresence).mockReturnValue(
      new Map([[1, { x: 100, y: 200, isVisible: true, opacity: 1 }]])
    );

    const { container } = render(<CollabCursors className="custom-class" />);
    expect(container.querySelector('.custom-class')).toBeInTheDocument();
  });

  it('has correct aria-label', () => {
    vi.mocked(useOthers).mockReturnValue([
      {
        connectionId: 1,
        presence: {
          cursor: { x: gridUnits(0.5), y: gridUnits(0.5) },
          name: 'User 1',
          color: '#ff0000',
          interaction: { type: 'idle' },
        },
      },
    ]);
    vi.mocked(useInterpolatedPresence).mockReturnValue(
      new Map([[1, { x: 100, y: 200, isVisible: true, opacity: 1 }]])
    );

    render(<CollabCursors />);
    expect(screen.getByLabelText(/Viewing with 1 others/)).toBeInTheDocument();
  });

  // A cursor travels as a share of the grid box: 33 px per column and, at a
  // 21 mm row on a 42 mm grid, 17 px per row, plus the 1 px outer gap.
  it.each([
    { pitchY: 21, position: '100,69' },
    { pitchY: undefined, position: '100,133' },
  ])('places a remote cursor on the grid at depth pitch $pitchY', ({ pitchY, position }) => {
    useLayoutStore.setState({
      layout: createTestLayout({
        drawer: { width: gridUnits(6), depth: gridUnits(8), height: heightUnits(12) },
        ...(pitchY !== undefined && { gridUnitMmY: mm(pitchY) }),
      }),
    });
    const cursor = { x: gridUnits(100 / 199), y: gridUnits(0.5) };
    vi.mocked(useOthers).mockReturnValue([
      {
        connectionId: 1,
        presence: { cursor, name: 'User 1', color: '#ff0000', interaction: { type: 'idle' } },
      },
    ]);
    vi.mocked(useInterpolatedPresence).mockImplementation(
      (gridWidth, gridHeight) =>
        new Map([
          [
            1,
            {
              x: Math.round(cursor.x * gridWidth),
              y: Math.round(cursor.y * gridHeight),
              isVisible: true,
              opacity: 1,
            },
          ],
        ])
    );

    render(<CollabCursors />);

    expect(screen.getByTestId('collab-cursor')).toHaveAttribute('data-position', position);
  });
});
