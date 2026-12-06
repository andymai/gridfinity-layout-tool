import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { SceneShape, SceneTrace } from '@/shared/scanTrace';
import { ScanReviewDetails } from './ScanReviewDetails';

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

const details = (units: 'mm' | 'px', shown: SceneShape[], over: { holesFound?: boolean } = {}) => {
  const onSetLength = vi.fn();
  const onKeepHoles = vi.fn();
  const onRemove = vi.fn();
  render(
    <ScanReviewDetails
      id="details"
      scene={scene(units)}
      shown={shown}
      disabled={false}
      exportDisabled={false}
      canRefine
      cardSteep={false}
      cardSize={{ longMm: 85.6, shortMm: 53.98 }}
      paper={null}
      holesFound={over.holesFound ?? false}
      keepHoles={false}
      exportTools={null}
      pointed={null}
      onPoint={vi.fn()}
      onNotCard={vi.fn()}
      onSetLength={onSetLength}
      onCardSize={vi.fn()}
      onPaper={vi.fn()}
      onKeepHoles={onKeepHoles}
      onRemove={onRemove}
    />
  );
  return { onSetLength, onKeepHoles, onRemove };
};

describe('ScanReviewDetails', () => {
  it('is a named region with the id the bar points to', () => {
    details('mm', [tool(10)]);
    expect(screen.getByRole('region', { name: 'More details' })).toHaveAttribute('id', 'details');
  });

  it('lists the tools of a photo with several, and removes one', () => {
    const { onRemove } = details('mm', [tool(10), tool(100)]);
    fireEvent.click(screen.getByRole('button', { name: 'Remove tool 2' }));
    expect(onRemove).toHaveBeenCalledWith(1);
  });

  it('has no list for a lone tool, and sets its length from the size line', () => {
    const { onSetLength } = details('mm', [tool(10)]);
    expect(screen.queryByRole('button', { name: /Remove tool/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Set length' }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '75' } });
    fireEvent.click(screen.getByRole('button', { name: 'Set' }));
    expect(onSetLength).toHaveBeenCalledWith(0, 75);
  });

  it('leaves the length of an unsized lone tool to the field under the photo', () => {
    details('px', [tool(10)]);
    expect(screen.getByText('No size reference found')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Set length' })).toBeNull();
  });

  it('offers Keep holes only when a tool has one', () => {
    const { onKeepHoles } = details('mm', [tool(10)], { holesFound: true });
    fireEvent.click(screen.getByRole('switch', { name: 'Keep holes' }));
    expect(onKeepHoles).toHaveBeenCalledWith(true);
  });

  it('has Download, off until the scan has a size', () => {
    details('px', [tool(10)]);
    expect(screen.getByRole('button', { name: 'Download' })).toBeDisabled();
  });
});
