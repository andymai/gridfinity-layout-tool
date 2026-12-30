import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { SplitViewStrip } from './SplitViewStrip';
import type { BaseplateTiling } from '../../types/tiling';
import { cssValue } from '@/test/css';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

const basePieceFields = {
  paddingLeft: 0,
  paddingRight: 0,
  paddingFront: 0,
  paddingBack: 0,
  fractionalEdgeX: 'none',
  fractionalEdgeY: 'none',
  edges: { left: 'exterior', right: 'exterior', front: 'exterior', back: 'exterior' },
} as const;

const baseTiling: BaseplateTiling = {
  isSplit: true,
  cols: 2,
  rows: 1,
  colSizes: [5, 4],
  rowSizes: [6],
  pieces: [
    {
      ...basePieceFields,
      label: 'A1',
      col: 0,
      row: 0,
      widthUnits: 5,
      depthUnits: 6,
      gridOffsetX: 0,
      gridOffsetY: 0,
      edges: { left: 'exterior', right: 'join', front: 'exterior', back: 'exterior' },
      placementRotationDeg: 0,
    },
    {
      ...basePieceFields,
      label: 'B1',
      col: 1,
      row: 0,
      widthUnits: 4,
      depthUnits: 6,
      gridOffsetX: 5,
      gridOffsetY: 0,
      edges: { left: 'join', right: 'exterior', front: 'exterior', back: 'exterior' },
      placementRotationDeg: 0,
    },
  ],
  margins: [],
  totalWidthUnits: 9,
  totalDepthUnits: 6,
  stackCount: 1,
  stackSeparatorThickness: 0,
  bedLoads: 1,
  paddingReductionHint: null,
  isCustomSplit: false,
  bedOverages: [],
};

function lanes(axis: 'Vertical' | 'Horizontal'): HTMLElement[] {
  return screen
    .getAllByRole('button')
    .filter((b) => b.getAttribute('aria-label') === `baseplate.splitSeam${axis}`);
}

function controlsSection(): HTMLElement {
  const section = lanes('Vertical')[0].parentElement?.parentElement;
  if (!section) throw new Error('split controls not found');
  return section;
}

describe('SplitViewStrip', () => {
  const defaultProps = {
    tiling: baseTiling,
    tightPieces: [],
    hoveredPieceLabel: null,
    selectedPieceLabel: null,
    onHoverPiece: vi.fn(),
    onSelectPiece: vi.fn(),
    printBedSize: 256,
    gridUnitMm: 42,
    gridUnitMmY: 42,
    fractionalEdgeX: 'end' as const,
    fractionalEdgeY: 'end' as const,
    onChangeSplit: vi.fn(),
  };

  it('renders split info and reason', () => {
    render(<SplitViewStrip {...defaultProps} />);
    expect(screen.getByText('baseplate.splitInfo_other')).toBeInTheDocument();
    expect(screen.getByText('baseplate.splitReason')).toBeInTheDocument();
  });

  // Merging a custom plan back to one piece keeps this strip mounted, a state
  // the automatic path never rendered it in.
  it('uses the singular piece count when a custom plan leaves one piece', () => {
    render(
      <SplitViewStrip
        {...defaultProps}
        tiling={{ ...baseTiling, isCustomSplit: true, pieces: [baseTiling.pieces[0]] }}
      />
    );
    expect(screen.getByText('baseplate.splitInfo_one')).toBeInTheDocument();
    expect(screen.queryByText('baseplate.splitInfo_other')).not.toBeInTheDocument();
  });

  it('renders the build-plate load count (singular at 1)', () => {
    render(<SplitViewStrip {...defaultProps} />);
    expect(screen.getByText('baseplate.bedLoads_one')).toBeInTheDocument();
  });

  it('renders the build-plate load count (plural above 1)', () => {
    render(<SplitViewStrip {...defaultProps} tiling={{ ...baseTiling, bedLoads: 3 }} />);
    expect(screen.getByText('baseplate.bedLoads_other')).toBeInTheDocument();
  });

  it('renders one button per piece', () => {
    render(<SplitViewStrip {...defaultProps} />);
    const pieceButtons = screen
      .getAllByRole('button')
      .filter((b) => b.getAttribute('aria-label')?.startsWith('baseplate.pieceLabel'));
    expect(pieceButtons).toHaveLength(2);
  });

  it('omits the padding hint when no hint is present', () => {
    render(<SplitViewStrip {...defaultProps} />);
    expect(screen.queryByText('baseplate.paddingHint_other')).not.toBeInTheDocument();
  });

  it('renders the padding reduction hint when present', () => {
    const tilingWithHint: BaseplateTiling = {
      ...baseTiling,
      paddingReductionHint: { axis: 'x', reductionMm: 10, piecesSaved: 2 },
    };
    render(<SplitViewStrip {...defaultProps} tiling={tilingWithHint} />);
    expect(screen.getByText('baseplate.paddingHint_other')).toBeInTheDocument();
  });

  it('calls onHoverPiece on pointer enter and leave', () => {
    const onHoverPiece = vi.fn();
    render(<SplitViewStrip {...defaultProps} onHoverPiece={onHoverPiece} />);
    const a1 = screen.getByText('A1');
    fireEvent.pointerEnter(a1);
    expect(onHoverPiece).toHaveBeenCalledWith('A1');
    fireEvent.pointerLeave(a1);
    expect(onHoverPiece).toHaveBeenCalledWith(null);
  });

  it('calls onSelectPiece with label on click', () => {
    const onSelectPiece = vi.fn();
    render(<SplitViewStrip {...defaultProps} onSelectPiece={onSelectPiece} />);
    fireEvent.click(screen.getByText('A1'));
    expect(onSelectPiece).toHaveBeenCalledWith('A1');
  });

  it('toggles selection (deselects) when clicking the already-selected piece', () => {
    const onSelectPiece = vi.fn();
    render(
      <SplitViewStrip {...defaultProps} selectedPieceLabel="A1" onSelectPiece={onSelectPiece} />
    );
    fireEvent.click(screen.getByText('A1'));
    expect(onSelectPiece).toHaveBeenCalledWith(null);
  });

  describe('seam editing', () => {
    it('renders one lane per legal cut offset on each axis', () => {
      render(<SplitViewStrip {...defaultProps} />);
      // A 9-unit axis has 8 interior boundaries, a 6-unit axis has 5.
      expect(lanes('Vertical')).toHaveLength(8);
      expect(lanes('Horizontal')).toHaveLength(5);
    });

    it('marks only the lanes carrying an existing seam as pressed', () => {
      render(<SplitViewStrip {...defaultProps} />);
      const pressed = lanes('Vertical').filter((b) => b.getAttribute('aria-pressed') === 'true');
      expect(pressed).toHaveLength(1);
      // colSizes [5, 4] puts the single seam at offset 5, the 5th of 8 lanes.
      expect(lanes('Vertical').indexOf(pressed[0])).toBe(4);
    });

    it('adds a seam when an unset lane is clicked', () => {
      const onChangeSplit = vi.fn();
      render(<SplitViewStrip {...defaultProps} onChangeSplit={onChangeSplit} />);
      // Lane index 1 is offset 2, giving [2, 3, 4] alongside the existing seam at 5.
      fireEvent.click(lanes('Vertical')[1]);
      expect(onChangeSplit).toHaveBeenCalledWith({ cols: [2, 3, 4], rows: [6] });
    });

    it('removes a seam when its lane is clicked again', () => {
      const onChangeSplit = vi.fn();
      render(<SplitViewStrip {...defaultProps} onChangeSplit={onChangeSplit} />);
      fireEvent.click(lanes('Vertical')[4]);
      expect(onChangeSplit).toHaveBeenCalledWith({ cols: [9], rows: [6] });
    });

    it('cuts the depth axis from the front, matching the map drawn front-at-bottom', () => {
      const onChangeSplit = vi.fn();
      render(<SplitViewStrip {...defaultProps} onChangeSplit={onChangeSplit} />);
      fireEvent.click(lanes('Horizontal')[1]);
      expect(onChangeSplit).toHaveBeenCalledWith({ cols: [5, 4], rows: [2, 4] });
    });

    it('shows the custom caption instead of the bed reason under a custom plan', () => {
      render(<SplitViewStrip {...defaultProps} tiling={{ ...baseTiling, isCustomSplit: true }} />);
      expect(screen.getByText('baseplate.splitCustom')).toBeInTheDocument();
      expect(screen.queryByText('baseplate.splitReason')).not.toBeInTheDocument();
    });

    it('offers reset-to-automatic only under a custom plan', () => {
      const { rerender } = render(<SplitViewStrip {...defaultProps} />);
      expect(screen.queryByText('baseplate.splitResetAuto')).not.toBeInTheDocument();

      const onChangeSplit = vi.fn();
      rerender(
        <SplitViewStrip
          {...defaultProps}
          tiling={{ ...baseTiling, isCustomSplit: true }}
          onChangeSplit={onChangeSplit}
        />
      );
      fireEvent.click(screen.getByText('baseplate.splitResetAuto'));
      expect(onChangeSplit).toHaveBeenCalledWith(undefined);
    });

    it('keeps the reset button on one line beside the hint', () => {
      render(<SplitViewStrip {...defaultProps} tiling={{ ...baseTiling, isCustomSplit: true }} />);
      const reset = screen.getByRole('button', { name: 'baseplate.splitResetAuto' });
      const hint = screen.getByText('baseplate.splitEditHint');
      expect(reset).toHaveClass('shrink-0', 'whitespace-nowrap');
      expect(hint).toHaveClass('min-w-0', 'flex-1');
      expect(hint.parentElement).toBe(reset.parentElement);
      expect(reset.parentElement).toHaveClass('flex');
      expect(reset.parentElement).not.toHaveClass('flex-wrap');
    });
  });

  describe('over-bed pieces', () => {
    const overBed: BaseplateTiling = {
      ...baseTiling,
      isCustomSplit: true,
      bedOverages: [{ label: 'A1', overWidthMm: 44, overDepthMm: 0 }],
    };

    it('raises an alert naming the offending pieces', () => {
      render(<SplitViewStrip {...defaultProps} tiling={overBed} />);
      expect(screen.getByRole('alert')).toHaveTextContent('baseplate.splitOverBed');
    });

    it('keeps split controls in place when a split error appears', () => {
      const { rerender } = render(
        <SplitViewStrip {...defaultProps} tiling={{ ...baseTiling, isCustomSplit: true }} />
      );
      const controlsBefore = controlsSection();
      const panel = controlsBefore.parentElement;
      if (!panel) throw new Error('panel not found');
      const indexBefore = Array.from(panel.children).indexOf(controlsBefore);
      const resetRowBefore = screen.getByRole('button', {
        name: 'baseplate.splitResetAuto',
      }).parentElement;
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();

      rerender(<SplitViewStrip {...defaultProps} tiling={overBed} />);

      const controlsAfter = controlsSection();
      expect(controlsAfter).toBe(controlsBefore);
      expect(Array.from(panel.children).indexOf(controlsAfter)).toBe(indexBefore);
      const alert = screen.getByRole('alert');
      expect(alert.parentElement).toBe(panel);
      expect(
        controlsAfter.compareDocumentPosition(alert) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
      const resetRow = screen.getByRole('button', {
        name: 'baseplate.splitResetAuto',
      }).parentElement;
      expect(resetRow).toBe(resetRowBefore);
      if (!resetRow) throw new Error('reset row not found');
      expect(
        resetRow.compareDocumentPosition(alert) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
    });

    it('places the padding hint below the split controls', () => {
      render(
        <SplitViewStrip
          {...defaultProps}
          tiling={{
            ...baseTiling,
            paddingReductionHint: { axis: 'x', reductionMm: 10, piecesSaved: 2 },
          }}
        />
      );
      const hint = screen.getByText('baseplate.paddingHint_other');
      expect(
        controlsSection().compareDocumentPosition(hint) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
    });

    it('labels the offending piece distinctly from a fitting one', () => {
      render(<SplitViewStrip {...defaultProps} tiling={overBed} />);
      expect(screen.getByText('A1')).toHaveAttribute('aria-label', 'baseplate.pieceLabelOverBed');
      expect(screen.getByText('B1')).toHaveAttribute('aria-label', 'baseplate.pieceLabel');
    });
  });

  it('marks a tight piece on the map and names it in a note below', () => {
    render(<SplitViewStrip {...defaultProps} tightPieces={[{ label: 'B1', roomMm: 0.5 }]} />);
    expect(screen.getByText('B1')).toHaveClass('border-warning');
    expect(screen.getByText('A1')).not.toHaveClass('border-warning');
    const note = screen.getByText('B1: baseplate.bedRoomTight');
    expect(
      controlsSection().compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it('leaves the piece name out of the note when a custom plan has one piece', () => {
    const onePiece = {
      ...baseTiling,
      isSplit: false,
      isCustomSplit: true,
      pieces: [baseTiling.pieces[0]],
    };
    render(
      <SplitViewStrip
        {...defaultProps}
        tiling={onePiece}
        tightPieces={[{ label: 'A1', roomMm: 0.5 }]}
      />
    );
    expect(screen.getByRole('status')).toHaveTextContent(/^baseplate\.bedRoomTight$/);
  });

  // The map used to lay out its tracks in grid UNITS while padding is mm on the
  // outermost pieces, so a padded plate's edge tracks were drawn the same width
  // as its interior ones and every seam sat at the wrong fraction of the plate.
  describe('padded plate', () => {
    const paddedTiling: BaseplateTiling = {
      ...baseTiling,
      cols: 3,
      colSizes: [3, 3, 3],
      totalWidthUnits: 9,
      pieces: [
        { ...baseTiling.pieces[0], label: 'A1', col: 0, widthUnits: 3, paddingLeft: 20 },
        { ...baseTiling.pieces[1], label: 'B1', col: 1, widthUnits: 3, gridOffsetX: 3 },
        {
          ...baseTiling.pieces[1],
          label: 'C1',
          col: 2,
          widthUnits: 3,
          gridOffsetX: 6,
          paddingRight: 8,
        },
      ],
    };

    function mapGrid(): HTMLElement {
      const view = screen.getByLabelText('baseplate.sectionView');
      const grid = view.firstElementChild;
      if (!(grid instanceof HTMLElement)) throw new Error('map grid not found');
      return grid;
    }

    it('sizes the outer tracks by their real millimetres', () => {
      render(<SplitViewStrip {...defaultProps} tiling={paddedTiling} />);
      expect(mapGrid().style.gridTemplateColumns).toBe('146fr 126fr 134fr');
    });

    it('draws the seams and their ruler ticks at the same fraction of the plate', () => {
      render(<SplitViewStrip {...defaultProps} tiling={paddedTiling} />);
      // 20mm padding + 3 units of 42mm, over a 406mm plate.
      const expected = cssValue('left', `${(146 / 406) * 100}%`);
      const seamLine = mapGrid().parentElement?.querySelector<HTMLElement>('span.bg-accent');
      expect(seamLine?.style.left).toBe(expected);
      const tick = lanes('Vertical').find((b) => b.getAttribute('aria-pressed') === 'true');
      expect(tick?.style.left).toBe(expected);
    });

    it('gives the column ruler the same box as the map, so the two cannot drift', () => {
      render(<SplitViewStrip {...defaultProps} tiling={paddedTiling} />);
      const ruler = lanes('Vertical')[0].parentElement;
      expect(ruler).toBeInstanceOf(HTMLElement);
      const view = screen.getByLabelText('baseplate.sectionView');
      expect((ruler as HTMLElement).style.width).toBe(view.style.width);
      expect(view.style.width).not.toBe('');
    });
  });
});
