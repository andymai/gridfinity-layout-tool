import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { createDefaultLayout } from '@/core/constants';
import { gridUnits } from '@/core/types';
import { GhostBin } from './GhostBin';
import type { GhostBinShape, GhostTone } from './GhostBin';

const drawer = { ...createDefaultLayout().drawer, width: gridUnits(4), depth: gridUnits(4) };
const frame = { drawer, cellSize: 40, cellSizeY: 40, gap: 1 };
const bin: GhostBinShape = {
  id: 'g1',
  x: gridUnits(0),
  y: gridUnits(0),
  width: gridUnits(2),
  depth: gridUnits(2),
  label: 'Tray',
  color: '#336699',
};
const L = {
  cols: 4,
  rows: 4,
  cells: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0] as (0 | 1)[],
};

function ghost(tone?: GhostTone, shape = bin) {
  const { container } = render(
    <div style={{ display: 'grid' }}>
      <GhostBin bin={shape} frame={frame} {...(tone ? { tone } : {})} />
    </div>
  );
  const el = container.querySelector('[data-tone]');
  if (!(el instanceof HTMLElement)) throw new Error('no ghost');
  return el;
}

describe('GhostBin', () => {
  it.each([
    [undefined, 'proposed', 'var(--color-accent)'],
    ['ready', 'ready', 'var(--color-success)'],
    ['blocked', 'blocked', 'var(--color-error)'],
  ] as const)('outlines a %s ghost in its tone', (tone, name, stroke) => {
    const el = ghost(tone);
    expect(el.dataset.tone).toBe(name);
    expect(el.style.border).toBe(`2px dashed ${stroke}`);
  });

  it('stripes a blocked ghost in the error colour in place of its category', () => {
    const blocked = ghost('blocked').style;
    expect(blocked.backgroundColor).toContain('var(--color-error)');
    expect(blocked.backgroundImage).toContain('repeating-linear-gradient');
    const ready = ghost('ready').style;
    expect(ready.backgroundColor).toContain('#336699');
    expect(ready.backgroundImage).toBe('');
  });

  it('strokes a shaped ghost along its outline in the tone colour', () => {
    const el = ghost('blocked', { ...bin, cellMask: L });
    expect(el.style.border).toBe('');
    expect(el).toHaveClass('overflow-visible');
    expect(el.querySelector('[stroke="var(--color-error)"]')).not.toBeNull();
    const fill = el.querySelector('[data-testid="bin-shape-fill"]');
    expect(fill instanceof HTMLElement && fill.style.backgroundImage).toContain(
      'repeating-linear-gradient'
    );
  });

  it('marks a placement ghost with its own attribute', () => {
    const { container } = render(
      <div style={{ display: 'grid' }}>
        <GhostBin bin={bin} frame={frame} marker="data-placement-ghost" />
      </div>
    );
    expect(container.querySelector('[data-placement-ghost="g1"]')).not.toBeNull();
    expect(container.querySelector('[data-proposed-bin]')).toBeNull();
  });
});
