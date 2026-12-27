import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render } from '@testing-library/react';
import { CollabGhosts } from './CollabGhosts';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';
import { useLayoutStore } from '@/core/store/layout';
import {
  binId as brandBinId,
  categoryId,
  gridUnits,
  heightUnits,
  layerId as brandLayerId,
  mm,
} from '@/core/types';
import type { Bin, Drawer } from '@/core/types';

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
  })),
}));

import { useOthers } from '@/liveblocks.config';
import type { InteractionHint } from '@/liveblocks.config';
import { cssValue } from '@/test/css';
import { layoutCommands } from '@/test/layoutCommands';

describe('CollabGhosts', () => {
  beforeEach(() => {
    resetAllStores();
    vi.clearAllMocks();
  });

  it('renders without crashing', () => {
    render(<CollabGhosts />);
  });

  it('renders nothing when there are no other users', () => {
    vi.mocked(useOthers).mockReturnValue([]);
    const { container } = render(<CollabGhosts />);
    expect(container.firstChild).toBeNull();
  });

  it('renders nothing when all users are idle', () => {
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
    const { container } = render(<CollabGhosts />);
    expect(container.firstChild).toBeNull();
  });

  it('renders drawing ghost when user is drawing', () => {
    vi.mocked(useOthers).mockReturnValue([
      {
        connectionId: 1,
        presence: {
          cursor: { x: gridUnits(0.5), y: gridUnits(0.5) },
          name: 'User 1',
          color: '#ff0000',
          interaction: {
            type: 'drawing',
            start: { x: gridUnits(0), y: gridUnits(0) },
            current: { x: gridUnits(2), y: gridUnits(2) },
          },
        },
      },
    ]);
    const { container } = render(<CollabGhosts />);
    expect(container.firstChild).not.toBeNull();
  });

  it('renders dragging ghost when user is dragging bins', () => {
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

    const bins = useLayoutStore.getState().layout.bins;
    const binId = bins[0]?.id || 'bin1';

    vi.mocked(useOthers).mockReturnValue([
      {
        connectionId: 1,
        presence: {
          cursor: { x: gridUnits(0.5), y: gridUnits(0.5) },
          name: 'User 1',
          color: '#ff0000',
          interaction: {
            type: 'dragging',
            binIds: [binId],
            delta: { x: gridUnits(1), y: gridUnits(1) },
          },
        },
      },
    ]);
    const { container } = render(<CollabGhosts />);
    expect(container.firstChild).not.toBeNull();
  });

  it('renders resizing ghost when user is resizing bins', () => {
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

    const bins = useLayoutStore.getState().layout.bins;
    const binId = bins[0]?.id || 'bin1';

    vi.mocked(useOthers).mockReturnValue([
      {
        connectionId: 1,
        presence: {
          cursor: { x: gridUnits(0.5), y: gridUnits(0.5) },
          name: 'User 1',
          color: '#ff0000',
          interaction: { type: 'resizing', binIds: [binId], handle: 'se' },
        },
      },
    ]);
    const { container } = render(<CollabGhosts />);
    expect(container.firstChild).not.toBeNull();
  });

  it('applies custom className', () => {
    vi.mocked(useOthers).mockReturnValue([
      {
        connectionId: 1,
        presence: {
          cursor: { x: gridUnits(0.5), y: gridUnits(0.5) },
          name: 'User 1',
          color: '#ff0000',
          interaction: {
            type: 'drawing',
            start: { x: gridUnits(0), y: gridUnits(0) },
            current: { x: gridUnits(1), y: gridUnits(1) },
          },
        },
      },
    ]);
    const { container } = render(<CollabGhosts className="custom-class" />);
    expect(container.querySelector('.custom-class')).toBeInTheDocument();
  });

  it('is aria-hidden for accessibility', () => {
    vi.mocked(useOthers).mockReturnValue([
      {
        connectionId: 1,
        presence: {
          cursor: { x: gridUnits(0.5), y: gridUnits(0.5) },
          name: 'User 1',
          color: '#ff0000',
          interaction: {
            type: 'drawing',
            start: { x: gridUnits(0), y: gridUnits(0) },
            current: { x: gridUnits(1), y: gridUnits(1) },
          },
        },
      },
    ]);
    const { container } = render(<CollabGhosts />);
    expect(container.querySelector('[aria-hidden="true"]')).toBeInTheDocument();
  });
});

/**
 * presence.color is written by the remote client and is neither schema
 * validated by Liveblocks nor re-validated by the server. It lands in a CSS
 * `background` shorthand, which accepts a comma-separated url() layer, so a
 * crafted value needs no ';' breakout to make the victim's browser fetch an
 * attacker URL — and the site's CSP is report-only, so nothing downstream
 * blocks the request.
 */
describe('CollabGhosts — untrusted presence colour', () => {
  beforeEach(() => {
    resetAllStores();
    vi.clearAllMocks();
  });

  function renderWithColor(color: unknown) {
    vi.mocked(useOthers).mockReturnValue([
      {
        connectionId: 1,
        presence: {
          cursor: { x: gridUnits(0.5), y: gridUnits(0.5) },
          name: 'User 1',
          color: color as string,
          interaction: {
            type: 'drawing',
            start: { x: gridUnits(0), y: gridUnits(0) },
            current: { x: gridUnits(2), y: gridUnits(2) },
          },
        },
      },
    ]);
    return render(<CollabGhosts />);
  }

  it('never emits a url() from an injected colour', () => {
    const { container } = renderWithColor('red),url(https://evil.example/x)/*');
    expect(container.innerHTML).not.toContain('url(');
    expect(container.innerHTML).not.toContain('evil.example');
  });

  it('still renders the ghost, using the fallback colour', () => {
    const { container } = renderWithColor('red),url(https://evil.example/x)/*');
    expect(container.firstChild).not.toBeNull();
  });

  it('leaves a legitimate colour intact', () => {
    const { container } = renderWithColor('#3B82F6');
    expect(container.innerHTML.toLowerCase()).toContain(cssValue('color', '#3B82F6').toLowerCase());
  });

  it('survives a non-string colour', () => {
    const { container } = renderWithColor(undefined);
    expect(container.firstChild).not.toBeNull();
  });
});

// Cells are 32 px across, so a 21 mm row on a 42 mm grid is 16 px deep. The
// front edge is at the bottom: rows count down from the back of the drawer.
describe('CollabGhosts on a grid that is not square', () => {
  beforeEach(() => {
    resetAllStores();
    vi.clearAllMocks();
  });

  const moved: InteractionHint = {
    type: 'dragging',
    binIds: ['bin'],
    delta: { x: gridUnits(1), y: gridUnits(2) },
  };
  const drawn: InteractionHint = {
    type: 'drawing',
    start: { x: gridUnits(2), y: gridUnits(5) },
    current: { x: gridUnits(3), y: gridUnits(3) },
  };
  const resized: InteractionHint = { type: 'resizing', binIds: ['bin'], handle: 's' };

  function ghostBox(
    interaction: InteractionHint,
    pitchY?: number,
    { drawer, bin }: { drawer?: Partial<Drawer>; bin?: Partial<Bin> } = {}
  ) {
    useLayoutStore.setState({
      layout: createTestLayout({
        drawer: {
          width: gridUnits(6),
          depth: gridUnits(8),
          height: heightUnits(12),
          ...drawer,
        },
        bins: [
          createTestBin({
            id: brandBinId('bin'),
            x: gridUnits(1),
            y: gridUnits(1),
            width: gridUnits(2),
            depth: gridUnits(3),
            ...bin,
          }),
        ],
        ...(pitchY !== undefined && { gridUnitMmY: mm(pitchY) }),
      }),
    });
    vi.mocked(useOthers).mockReturnValue([
      {
        connectionId: 1,
        presence: { cursor: null, name: 'User 1', color: '#ff0000', interaction },
      },
    ]);
    const { container } = render(<CollabGhosts />);
    const { left, top, width, height } = (
      container.firstElementChild?.firstElementChild as HTMLElement
    ).style;
    return { left, top, width, height };
  }

  it.each([
    ['dragged', moved, { left: '67px', top: '35px', width: '65px', height: '50px' }],
    ['drawn', drawn, { left: '67px', top: '35px', width: '65px', height: '50px' }],
    ['resized', resized, { left: '34px', top: '69px', width: '65px', height: '50px' }],
  ])('draws a %s bin where the grid shows it', (_name, interaction, box) => {
    expect(ghostBox(interaction, 21)).toEqual(box);
  });

  it.each([
    ['dragged', moved, { left: '67px', top: '67px', width: '65px', height: '98px' }],
    ['drawn', drawn, { left: '67px', top: '67px', width: '65px', height: '98px' }],
    ['resized', resized, { left: '34px', top: '133px', width: '65px', height: '98px' }],
  ])('keeps a %s bin where it was on a square grid', (_name, interaction, box) => {
    expect(ghostBox(interaction)).toEqual(box);
  });

  it('counts a half row at the back once', () => {
    const box = ghostBox(resized, 21, {
      drawer: { depth: gridUnits(8.5), fractionalEdgeY: 'end' },
    });
    expect(box).toMatchObject({ top: '77.5px', height: '50px' });
  });

  // The front half row starts below the 8 full rows: 1 + 8 * 17.
  it('draws a bin in a half row at the front', () => {
    const box = ghostBox(resized, 21, {
      drawer: { depth: gridUnits(8.5), fractionalEdgeY: 'start' },
      bin: { y: gridUnits(0), depth: gridUnits(0.5) },
    });
    expect(box).toMatchObject({ top: '137px', height: '7.5px' });
  });

  // Above a front half row a ghost sits 1 px too far back, as the local
  // placement outline does, on square grids too.
  it('counts a half row at the front once', () => {
    const box = ghostBox(resized, 21, {
      drawer: { depth: gridUnits(8.5), fractionalEdgeY: 'start' },
      bin: { y: gridUnits(0.5) },
    });
    expect(box.height).toBe('50px');
    expect(Math.abs(parseFloat(box.top) - (1 + 5 * 17))).toBeLessThanOrEqual(1);
  });
});
