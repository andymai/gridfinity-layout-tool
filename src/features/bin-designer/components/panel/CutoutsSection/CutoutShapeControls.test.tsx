import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { CutoutShapeControls } from './CutoutShapeControls';
import { hasShapeControls } from './cutoutSectionVisibility';
import type { Cutout } from '@/features/bin-designer/types';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

function makeCutout(overrides: Partial<Cutout> = {}): Cutout {
  return {
    id: 'c1',
    shape: 'rectangle',
    x: 0,
    y: 0,
    width: 20,
    depth: 20,
    cutDepth: 5,
    rotation: 0,
    cornerRadius: 0,
    label: '',
    groupId: null,
    ...overrides,
  };
}

function renderControls(cutout: Cutout) {
  return render(
    <CutoutShapeControls cutout={cutout} maxWidth={100} maxDepth={100} onUpdate={vi.fn()} />
  );
}

describe('hasShapeControls', () => {
  it('is true only for polygon, circle and trapezoid', () => {
    expect(hasShapeControls('polygon')).toBe(true);
    expect(hasShapeControls('circle')).toBe(true);
    expect(hasShapeControls('trapezoid')).toBe(true);
    expect(hasShapeControls('rectangle')).toBe(false);
    expect(hasShapeControls('slot')).toBe(false);
    expect(hasShapeControls('path')).toBe(false);
  });
});

describe('CutoutShapeControls', () => {
  it('shows sides, across-flats and a preset menu for a polygon', () => {
    renderControls(makeCutout({ shape: 'polygon', sides: 6 }));
    expect(screen.getByText('binDesigner.cutouts.sides')).toBeInTheDocument();
    expect(screen.getByText('binDesigner.cutouts.acrossFlats')).toBeInTheDocument();
    expect(screen.getByText('binDesigner.cutouts.sizePreset')).toBeInTheDocument();
  });

  it('shows only a preset menu for a circle (no sides)', () => {
    renderControls(makeCutout({ shape: 'circle' }));
    expect(screen.getByText('binDesigner.cutouts.sizePreset')).toBeInTheDocument();
    expect(screen.queryByText('binDesigner.cutouts.sides')).not.toBeInTheDocument();
  });

  it('sets a trapezoid by its end widths, keeping its centre', () => {
    const onUpdate = vi.fn();
    render(
      <CutoutShapeControls
        cutout={makeCutout({ shape: 'trapezoid', x: 10, y: 10, width: 20, depth: 40, taper: 0.5 })}
        maxWidth={100}
        maxDepth={100}
        onUpdate={onUpdate}
      />
    );
    expect(screen.getByText('binDesigner.cutouts.cornerRadius')).toBeInTheDocument();
    const top = screen.getByRole('spinbutton', { name: 'binDesigner.cutouts.topWidth' });
    expect(top).toHaveValue('10');
    fireEvent.focus(top);
    fireEvent.change(top, { target: { value: '30' } });
    fireEvent.keyDown(top, { key: 'Enter' });
    // The top end is now the wider one, so it sets the width and the bottom narrows.
    expect(onUpdate).toHaveBeenCalledWith({
      taper: -(1 - 20 / 30),
      x: 5,
      y: 10,
      width: 30,
      depth: 40,
    });
  });

  // 12 × (1 − 0.4) is 7.199999999999999, which the field shows as 7.2.
  it('writes nothing when an end width field is focused and left as it was', () => {
    const onUpdate = vi.fn();
    render(
      <CutoutShapeControls
        cutout={makeCutout({ shape: 'trapezoid', width: 12, depth: 40, taper: 0.4 })}
        maxWidth={100}
        maxDepth={100}
        onUpdate={onUpdate}
      />
    );
    for (const name of ['binDesigner.cutouts.topWidth', 'binDesigner.cutouts.bottomWidth']) {
      const field = screen.getByRole('spinbutton', { name });
      fireEvent.focus(field);
      fireEvent.blur(field);
      fireEvent.focus(field);
      fireEvent.keyDown(field, { key: 'Enter' });
    }
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it('renders nothing for rectangle and slot (no parametric sizing)', () => {
    const { container: rect } = renderControls(makeCutout({ shape: 'rectangle' }));
    expect(rect).toBeEmptyDOMElement();
    const { container: slot } = renderControls(makeCutout({ shape: 'slot', width: 30, depth: 12 }));
    expect(slot).toBeEmptyDOMElement();
  });
});
