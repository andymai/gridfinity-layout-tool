import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { BinShapeFill } from './BinShapeFill';
import { binShapeOutline } from '@/shared/utils/binShapeOutline';

const shape = binShapeOutline({
  x: 0,
  y: 0,
  width: 2,
  depth: 2,
  cellMask: {
    cols: 4,
    rows: 4,
    cells: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0],
  },
});

describe('BinShapeFill', () => {
  it('clips the fill to the shape and gives each bin its own clip', () => {
    if (!shape) throw new Error('expected a shape');
    const props = { shape, color: '#ff0000', stroke: '#000', strokeWidth: 1, interactive: true };
    const { container } = render(
      <>
        <BinShapeFill {...props} />
        <BinShapeFill {...props} />
      </>
    );
    const ids = [...container.querySelectorAll('clipPath')].map((c) => c.id);
    expect(new Set(ids).size).toBe(2);
    const fills = screen.getAllByTestId('bin-shape-fill');
    expect(fills[0].style.clipPath).toContain(ids[0]);
    expect(container.querySelector('clipPath path')?.getAttribute('d')).toBe(shape.clipPath);
  });

  it('takes no pointer events while the bin is not interactive', () => {
    if (!shape) throw new Error('expected a shape');
    render(
      <BinShapeFill
        shape={shape}
        color="#ff0000"
        stroke="#000"
        strokeWidth={1}
        interactive={false}
      />
    );
    expect(screen.getByTestId('bin-shape-fill').style.pointerEvents).toBe('none');
  });

  it('pulses inside the shape only', () => {
    if (!shape) throw new Error('expected a shape');
    const props = { shape, color: '#ff0000', stroke: '#000', strokeWidth: 1, interactive: true };
    const { container, rerender } = render(<BinShapeFill {...props} />);
    expect(container.querySelector('[data-bin-pulse]')).toBeNull();

    rerender(<BinShapeFill {...props} pulse />);
    const pulse = container.querySelector<HTMLElement>('[data-bin-pulse]');
    expect(pulse?.style.clipPath).toBe(screen.getByTestId('bin-shape-fill').style.clipPath);
  });
});
