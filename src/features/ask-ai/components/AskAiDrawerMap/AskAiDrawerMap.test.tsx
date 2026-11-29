import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { AskAiDrawerMap } from './AskAiDrawerMap';

describe('AskAiDrawerMap', () => {
  it('draws each bin with its label, and outlines the changed ones', () => {
    render(
      <AskAiDrawerMap
        grid={{ width: 4, depth: 3 }}
        label="Desk: 4 × 3 units"
        bins={[
          { label: 'Pliers', x: 0, y: 0, width: 2, depth: 2, layer: 1, color: '#3b82f6' },
          {
            label: 'M3',
            x: 3,
            y: 0,
            width: 1,
            depth: 1,
            layer: 1,
            color: '#ef4444',
            changed: true,
          },
        ]}
      />
    );
    const map = screen.getByRole('img', { name: 'Desk: 4 × 3 units' });
    expect(map).toHaveTextContent('Pliers');
    const outlined = map.querySelectorAll('rect[stroke-dasharray]');
    expect(outlined).toHaveLength(1);
    expect(outlined[0]?.nextElementSibling).toHaveTextContent('M3');
  });

  it('draws a change as new bins on dimmed ones, and a mini map without labels', () => {
    const bins = [
      { label: 'Tape', x: 0, y: 0, width: 2, depth: 2, layer: 1, color: '#3b82f6' },
      { label: 'Cumin', x: 3, y: 0, width: 1, depth: 1, layer: 1, color: '#ef4444', changed: true },
    ];
    const { rerender } = render(
      <AskAiDrawerMap grid={{ width: 4, depth: 3 }} label="After" bins={bins} tone="change" />
    );
    const map = screen.getByRole('img', { name: 'After' });
    const [kept, fresh] = map.querySelectorAll('g rect');
    expect(kept).toHaveClass('fill-stroke-subtle');
    expect(fresh).toHaveClass('fill-accent-muted', 'stroke-accent');
    expect(fresh).toHaveAttribute('stroke-dasharray');
    rerender(
      <AskAiDrawerMap grid={{ width: 4, depth: 3 }} label="After" bins={bins} tone="mini" />
    );
    expect(screen.getByRole('img', { name: 'After' })).not.toHaveTextContent('Cumin');
  });
});
