import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { StagingBin } from './StagingBin';
import { binId, categoryId } from '@/core/types';
import type { PackedBin } from '@/features/staging/utils/packing';

type StagingBinProps = ComponentProps<typeof StagingBin>;
type StagingBinOverrides = Partial<Omit<StagingBinProps, 'bin'>> & { bin?: Partial<PackedBin> };

/**
 * Helper to create a grid container wrapper for StagingBin.
 * The component uses CSS Grid positioning, so it must be wrapped correctly.
 */
function renderInGrid(ui: React.ReactElement) {
  return render(
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(10, 40px)',
        gridTemplateRows: 'repeat(10, 40px)',
        gap: '4px',
      }}
    >
      {ui}
    </div>
  );
}

/**
 * Helper to get a bin element by its ID
 */
function getBinElement(container: HTMLElement, binIdValue: string): HTMLElement {
  const element = container.querySelector(`[data-staging-bin-id="${binIdValue}"]`);
  if (!element) throw new Error(`Bin with id ${binIdValue} not found`);
  return element as HTMLElement;
}

describe('StagingBin', () => {
  /** Helper to create default props with all required callbacks */
  function defaultProps(overrides: StagingBinOverrides = {}): StagingBinProps {
    const defaultBin: PackedBin = {
      id: binId('bin-1'),
      x: 0,
      y: 0,
      width: 3,
      depth: 2,
      height: 4,
      category: categoryId('cat-1'),
      label: 'Tools',
    };

    // bin is merged field-by-field into the default bin, so it must not be
    // re-applied by the rest spread below
    const { bin: binOverride, ...otherOverrides } = overrides;

    return {
      bin: { ...defaultBin, ...binOverride },
      categoryColor: '#3b82f6',
      isSelected: false,
      isDragging: false,
      isHovered: false,
      isTouchDevice: false,
      cellSize: 40,
      gap: 4,
      gridHeight: 10,
      hasFractionalWidth: false,
      integerWidth: 10,
      fractionalWidthPart: 0,
      fractionalCellWidth: 0,
      onBinClick: vi.fn<StagingBinProps['onBinClick']>(),
      onBinPointerDown: vi.fn<StagingBinProps['onBinPointerDown']>(),
      onBinPointerMove: vi.fn<StagingBinProps['onBinPointerMove']>(),
      onBinPointerEnd: vi.fn<StagingBinProps['onBinPointerEnd']>(),
      onBinContextMenu: vi.fn<StagingBinProps['onBinContextMenu']>(),
      onPointerEnter: vi.fn<StagingBinProps['onPointerEnter']>(),
      onPointerLeave: vi.fn<StagingBinProps['onPointerLeave']>(),
      onRotate: vi.fn<StagingBinProps['onRotate']>(),
      ...otherOverrides,
    };
  }

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders bin with data attribute', () => {
    const props = defaultProps();
    const { container } = renderInGrid(<StagingBin {...props} />);

    const binElement = getBinElement(container, 'bin-1');
    expect(binElement).toBeInTheDocument();
    expect(binElement).toHaveAttribute('data-staging-bin-id', 'bin-1');
  });

  it('shows dimensions text with Unicode multiplication symbol', () => {
    const props = defaultProps({ bin: { width: 3, depth: 2 } });
    renderInGrid(<StagingBin {...props} />);

    // Note: uses Unicode × character, not 'x'
    expect(screen.getByText('3×2')).toBeInTheDocument();
  });

  it('shows label when it fits in large bin', () => {
    const props = defaultProps({
      bin: {
        width: 4,
        depth: 4,
        label: 'Tools',
      },
    });
    renderInGrid(<StagingBin {...props} />);

    // Label should be visible (primary text)
    expect(screen.getByText('Tools')).toBeInTheDocument();
    // Dimensions should appear as secondary text (if space allows)
    expect(screen.getByText('4×4')).toBeInTheDocument();
  });

  it('shows dimensions instead of label when label is too long', () => {
    const props = defaultProps({
      bin: {
        width: 1,
        depth: 1,
        label: 'Very Long Label That Will Not Fit',
      },
    });
    renderInGrid(<StagingBin {...props} />);

    // Label won't fit, so dimensions should be shown
    expect(screen.getByText('1×1')).toBeInTheDocument();
    // Long label should not be visible
    expect(screen.queryByText('Very Long Label That Will Not Fit')).not.toBeInTheDocument();
  });

  it('formats fractional dimensions correctly', () => {
    const props = defaultProps({
      bin: {
        width: 1.5,
        depth: 2.5,
      },
    });
    renderInGrid(<StagingBin {...props} />);

    expect(screen.getByText('1.5×2.5')).toBeInTheDocument();
  });

  it('applies category color as background', () => {
    const props = defaultProps({ categoryColor: '#ff5733' });
    const { container } = renderInGrid(<StagingBin {...props} />);

    const binElement = getBinElement(container, 'bin-1');
    expect(binElement).toHaveStyle({ backgroundColor: '#ff5733' });
  });

  it('shows selection ring when selected', () => {
    const props = defaultProps({ isSelected: true });
    const { container } = renderInGrid(<StagingBin {...props} />);

    const binElement = getBinElement(container, 'bin-1');
    expect(binElement).toHaveClass('ring-2', 'ring-selection-ring');
  });

  it('shows dragging state with dashed border', () => {
    const props = defaultProps({ isDragging: true });
    const { container } = renderInGrid(<StagingBin {...props} />);

    const binElement = getBinElement(container, 'bin-1');
    expect(binElement).toHaveClass('border-dashed');
  });

  it('hides text when dragging', () => {
    const props = defaultProps({
      isDragging: true,
      bin: { width: 3, depth: 2 },
    });
    renderInGrid(<StagingBin {...props} />);

    // Text should not be visible during drag
    expect(screen.queryByText('3×2')).not.toBeInTheDocument();
  });

  it('shows rotate button on hover for desktop', () => {
    const props = defaultProps({
      isHovered: true,
      isTouchDevice: false,
    });
    renderInGrid(<StagingBin {...props} />);

    // Rotate button should be present (has title "Rotate bin (R)")
    const rotateButton = screen.getByTitle('Rotate bin (R)');
    expect(rotateButton).toBeInTheDocument();
  });

  it('hides rotate button for a size-locked bin', () => {
    const props = defaultProps({
      isHovered: true,
      isTouchDevice: false,
      bin: { locked: true },
    });
    renderInGrid(<StagingBin {...props} />);

    expect(screen.queryByTitle('Rotate bin (R)')).not.toBeInTheDocument();
  });

  it('hides rotate button on touch devices', () => {
    const props = defaultProps({
      isHovered: true,
      isTouchDevice: true,
    });
    renderInGrid(<StagingBin {...props} />);

    // Rotate button should not be present on touch devices
    expect(screen.queryByTitle('Rotate bin (R)')).not.toBeInTheDocument();
  });

  it('hides rotate button when not hovered and not selected', () => {
    const props = defaultProps({
      isHovered: false,
      isSelected: false,
      isTouchDevice: false,
    });
    renderInGrid(<StagingBin {...props} />);

    expect(screen.queryByTitle('Rotate bin (R)')).not.toBeInTheDocument();
  });

  it('shows rotate button when selected even if not hovered', () => {
    const props = defaultProps({
      isHovered: false,
      isSelected: true,
      isTouchDevice: false,
    });
    renderInGrid(<StagingBin {...props} />);

    expect(screen.getByTitle('Rotate bin (R)')).toBeInTheDocument();
  });

  it('flips the rotate button below the bin for the visually top row (#2979)', () => {
    // gridHeight 10, a depth-2 bin at y=8 lands on the top row (gridRowStart === 1);
    // the button must escape downward (bottom: -22) so it doesn't overflow above the stash.
    const props = defaultProps({
      isHovered: true,
      gridHeight: 10,
      bin: {
        id: binId('bin-1'),
        x: 0,
        y: 8,
        width: 3,
        depth: 2,
        height: 4,
        category: categoryId('cat-1'),
        label: 'Tools',
      },
    });
    renderInGrid(<StagingBin {...props} />);

    const rotateButton = screen.getByTitle('Rotate bin (R)');
    expect(rotateButton.style.bottom).toBe('-22px');
    expect(rotateButton.style.top).toBe('');
  });

  it('keeps the rotate button above the bin for lower rows (#2979)', () => {
    // Same 10-row stash, but a bin at y=0 is the bottom row (gridRowStart === 9),
    // so the button stays at its normal position above the bin (top: -22).
    const props = defaultProps({
      isHovered: true,
      gridHeight: 10,
      bin: {
        id: binId('bin-1'),
        x: 0,
        y: 0,
        width: 3,
        depth: 2,
        height: 4,
        category: categoryId('cat-1'),
        label: 'Tools',
      },
    });
    renderInGrid(<StagingBin {...props} />);

    const rotateButton = screen.getByTitle('Rotate bin (R)');
    expect(rotateButton.style.top).toBe('-22px');
    expect(rotateButton.style.bottom).toBe('');
  });

  it('fires onBinClick with bin ID', () => {
    const props = defaultProps();
    const { container } = renderInGrid(<StagingBin {...props} />);

    const binElement = getBinElement(container, 'bin-1');
    fireEvent.click(binElement);

    expect(props.onBinClick).toHaveBeenCalledTimes(1);
    expect(props.onBinClick).toHaveBeenCalledWith('bin-1', expect.any(Object));
  });

  it('fires onBinContextMenu on right click', () => {
    const props = defaultProps();
    const { container } = renderInGrid(<StagingBin {...props} />);

    const binElement = getBinElement(container, 'bin-1');
    fireEvent.contextMenu(binElement);

    expect(props.onBinContextMenu).toHaveBeenCalledTimes(1);
    expect(props.onBinContextMenu).toHaveBeenCalledWith('bin-1', expect.any(Object));
  });

  it('fires onRotate from rotate button pointerDown', () => {
    const props = defaultProps({ isHovered: true });
    renderInGrid(<StagingBin {...props} />);

    const rotateButton = screen.getByTitle('Rotate bin (R)');
    fireEvent.pointerDown(rotateButton);

    expect(props.onRotate).toHaveBeenCalledTimes(1);
    expect(props.onRotate).toHaveBeenCalledWith('bin-1');
  });

  it('fires onBinPointerDown with bin ID', () => {
    const props = defaultProps();
    const { container } = renderInGrid(<StagingBin {...props} />);

    const binElement = getBinElement(container, 'bin-1');
    fireEvent.pointerDown(binElement);

    expect(props.onBinPointerDown).toHaveBeenCalledTimes(1);
    expect(props.onBinPointerDown).toHaveBeenCalledWith('bin-1', expect.any(Object));
  });

  it('fires onPointerEnter when pointer enters', () => {
    const props = defaultProps();
    const { container } = renderInGrid(<StagingBin {...props} />);

    const binElement = getBinElement(container, 'bin-1');
    fireEvent.pointerEnter(binElement);

    expect(props.onPointerEnter).toHaveBeenCalledTimes(1);
  });

  it('fires onPointerLeave when pointer leaves', () => {
    const props = defaultProps();
    const { container } = renderInGrid(<StagingBin {...props} />);

    const binElement = getBinElement(container, 'bin-1');
    fireEvent.pointerLeave(binElement);

    expect(props.onPointerLeave).toHaveBeenCalledTimes(1);
  });

  it('renders tooltip with bin details', () => {
    const props = defaultProps({
      bin: {
        width: 3,
        depth: 2,
        height: 4,
        label: 'Hardware',
      },
    });
    const { container } = renderInGrid(<StagingBin {...props} />);

    const binElement = getBinElement(container, 'bin-1');
    expect(binElement).toHaveAttribute('title', '3×2×4u - Hardware');
  });

  it('shows "Unlabeled" in tooltip when label is empty', () => {
    const props = defaultProps({
      bin: {
        width: 2,
        depth: 2,
        height: 3,
        label: '',
      },
    });
    const { container } = renderInGrid(<StagingBin {...props} />);

    const binElement = getBinElement(container, 'bin-1');
    expect(binElement).toHaveAttribute('title', '2×2×3u - Unlabeled');
  });

  it('applies transparent background when dragging', () => {
    const props = defaultProps({
      isDragging: true,
      categoryColor: '#3b82f6',
    });
    const { container } = renderInGrid(<StagingBin {...props} />);

    const binElement = getBinElement(container, 'bin-1');
    // When dragging, backgroundColor is not applied (transparent)
    expect(binElement).not.toHaveStyle({ backgroundColor: '#3b82f6' });
  });

  it('renders without text when bin is too small', () => {
    const props = defaultProps({
      bin: { width: 0.5, depth: 0.5 },
      cellSize: 20, // Small cell size means bin pixel width < 24
    });
    renderInGrid(<StagingBin {...props} />);

    // Text should not render for very small bins
    expect(screen.queryByText('0.5×0.5')).not.toBeInTheDocument();
  });

  it('handles fractional drawer width correctly', () => {
    // Bins always have integer positions (from packBins), but the drawer
    // may have fractional width requiring pixel-level width overrides
    const props = defaultProps({
      bin: {
        x: 0,
        y: 0,
        width: 2,
        depth: 1,
      },
      hasFractionalWidth: true,
      integerWidth: 8,
      fractionalWidthPart: 0.5,
      fractionalCellWidth: 20,
    });
    const { container } = renderInGrid(<StagingBin {...props} />);

    const binElement = getBinElement(container, 'bin-1');
    expect(binElement).toBeInTheDocument();
    // Width override should be applied when hasFractionalWidth is true
    const styleAttr = binElement.getAttribute('style') ?? '';
    expect(styleAttr).toContain('width');
  });

  describe('a custom shape', () => {
    // 2u × 2u with the back right grid unit left out.
    const cellMask = {
      cols: 4,
      rows: 4,
      cells: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0] as (0 | 1)[],
    };

    it('draws the shape, not the whole rectangle, and keeps the label in it', () => {
      const { container, getByTestId, getByText } = renderInGrid(
        <StagingBin
          {...defaultProps({ bin: { width: 2, depth: 2, cellMask }, isSelected: true })}
        />
      );
      const box = getBinElement(container, 'bin-1');
      expect(box.style.backgroundColor).toBe('');
      expect(box.className).not.toContain('ring-2');
      expect(getByTestId('bin-shape-fill').style.backgroundColor).toBe('rgb(59, 130, 246)');
      expect(getByText('Tools').closest('[style*="top: 50%"]')).not.toBeNull();
    });

    it('fits the label to the largest rectangle, not to the whole bin', () => {
      // 3u × 2u with the back right grid unit left out: the largest rectangle is 2u × 2u.
      const wide = {
        cols: 6,
        rows: 4,
        cells: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 1, 1, 0, 0] as (
          | 0
          | 1
        )[],
      };
      const bin = { width: 3, depth: 2, label: 'Storage supplies' };
      const plain = renderInGrid(<StagingBin {...defaultProps({ bin })} />);
      expect(plain.queryByText('Storage supplies')).not.toBeNull();
      plain.unmount();
      const shaped = renderInGrid(
        <StagingBin {...defaultProps({ bin: { ...bin, cellMask: wide } })} />
      );
      expect(shaped.queryByText('Storage supplies')).toBeNull();
      expect(shaped.queryByText('3×2')).not.toBeNull();
    });

    it('draws a plain rectangle when the shape does not fit the size', () => {
      const { container, queryByTestId } = renderInGrid(
        <StagingBin {...defaultProps({ bin: { width: 3, depth: 2, cellMask } })} />
      );
      expect(queryByTestId('bin-shape-fill')).toBeNull();
      expect(getBinElement(container, 'bin-1').style.backgroundColor).toBe('rgb(59, 130, 246)');
    });
  });
});
