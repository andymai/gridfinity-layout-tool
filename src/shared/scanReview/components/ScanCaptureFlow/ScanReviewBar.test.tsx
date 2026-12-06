import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { SceneShape, SceneTrace } from '@/shared/scanTrace';
import { ScanReviewBar } from './ScanReviewBar';

const tool = (x: number): SceneShape => {
  const points = [
    { x, y: 10 },
    { x: x + 60, y: 10 },
    { x: x + 60, y: 30 },
    { x, y: 30 },
  ];
  return { imagePoints: points, outputPoints: points };
};

const scene = (units: 'mm' | 'px'): SceneTrace => ({
  shapes: [],
  units,
  card: null,
  grid: null,
  reference: null,
});

const bar = (units: 'mm' | 'px', shown: SceneShape[], over: { open?: boolean } = {}) => {
  const onToggle = vi.fn();
  const onSetLength = vi.fn();
  const onAskedTool = vi.fn();
  const onUndo = vi.fn();
  render(
    <ScanReviewBar
      scene={scene(units)}
      shown={shown}
      open={over.open ?? false}
      detailsId="details"
      onToggle={onToggle}
      onSetLength={onSetLength}
      onAskedTool={onAskedTool}
      onUndo={onUndo}
    />
  );
  return { onToggle, onSetLength, onAskedTool, onUndo };
};

describe('ScanReviewBar', () => {
  it('gives the size of a lone tool that the photo measured', () => {
    bar('mm', [tool(10)]);
    expect(screen.getByText('≈ 60 × 20 mm')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('counts the tools when the photo holds several', () => {
    bar('mm', [tool(10), tool(100)]);
    expect(screen.getByText('2 tools found')).toBeInTheDocument();
  });

  it('asks for the length of the one tool of a photo with no size, and sets it', () => {
    const { onSetLength, onAskedTool } = bar('px', [tool(10)]);
    const field = screen.getByLabelText('How long is your tool, in mm?');
    expect(field).not.toHaveFocus();

    fireEvent.focus(field);
    expect(onAskedTool).toHaveBeenLastCalledWith(true);
    fireEvent.change(field, { target: { value: '120,5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Set' }));
    expect(onSetLength).toHaveBeenCalledWith(120.5);
    // The field goes away with the answer, so the Set itself lets the tool go.
    expect(onAskedTool).toHaveBeenLastCalledWith(false);
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();

    fireEvent.focus(field);
    fireEvent.blur(field);
    expect(onAskedTool).toHaveBeenLastCalledWith(false);
  });

  it('asks for the length of tool 1 when the photo holds several', () => {
    bar('px', [tool(10), tool(100)]);
    expect(screen.getByLabelText('How long is tool 1, in mm?')).toBeInTheDocument();
    expect(screen.getByText('2 tools found')).toBeInTheDocument();
  });

  it('drops a typed length when another trace puts another tool first', () => {
    const [long, short] = [tool(10), tool(100)];
    const at = (shown: SceneShape[]) => (
      <ScanReviewBar
        scene={scene('px')}
        shown={shown}
        open={false}
        detailsId="details"
        onToggle={vi.fn()}
        onSetLength={vi.fn()}
      />
    );
    const { rerender } = render(at([long, short]));
    const field = () => screen.getByLabelText('How long is tool 1, in mm?');
    fireEvent.change(field(), { target: { value: '90' } });

    // The same tool stays first: what the reader typed stays.
    rerender(at([long, short]));
    expect(field()).toHaveValue('90');

    rerender(at([short, long]));
    expect(field()).toHaveValue('');
  });

  it('opens the details, and leaves the size to them while they are open', () => {
    const { onToggle } = bar('mm', [tool(10)], { open: true });
    const details = screen.getByRole('button', { name: 'More details' });
    expect(details).toHaveAttribute('aria-expanded', 'true');
    expect(details).toHaveAttribute('aria-controls', 'details');
    expect(screen.queryByText('≈ 60 × 20 mm')).toBeNull();

    fireEvent.click(details);
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it('undoes the last change', () => {
    const { onUndo } = bar('mm', [tool(10)]);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(onUndo).toHaveBeenCalledTimes(1);
  });
});
