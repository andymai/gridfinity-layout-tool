import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SHARPEN_OFF, type SharpenState } from '../../useServerSharpen';
import { AiScaleOffer } from './AiScaleOffer';

const mocks = vi.hoisted(() => ({
  scale: null as {
    a: { x: number; y: number };
    b: { x: number; y: number };
    lengthMm: number;
  } | null,
}));
vi.mock('../../scanFlow', () => ({ modelScaleFor: () => mocks.scale }));

const CANVAS = {} as HTMLCanvasElement;
const done: SharpenState = { ...SHARPEN_OFF, stage: 'done', model: true };

function show(over: { state?: SharpenState; units?: 'mm' | 'px' } = {}) {
  const onUse = vi.fn();
  const view = render(
    <AiScaleOffer
      canvas={CANVAS}
      state={over.state ?? done}
      units={over.units ?? 'px'}
      onUse={onUse}
    />
  );
  return { ...view, onUse };
}

describe('AiScaleOffer', () => {
  beforeEach(() => {
    mocks.scale = { a: { x: 10, y: 20 }, b: { x: 410, y: 20 }, lengthMm: 100 };
  });

  it('offers the length that the AI read on a tape, for a photo with no scale', () => {
    const { container, onUse } = show();
    expect(container).toHaveTextContent('The AI read 100 mm on a tape or ruler in the photo.');
    fireEvent.click(screen.getByRole('button', { name: 'Use it as the scale' }));
    expect(onUse).toHaveBeenCalledWith({
      kind: 'ruler',
      ruler: { a: { x: 10, y: 20 }, b: { x: 410, y: 20 }, lengthMm: 100 },
    });
  });

  it('goes when the reader says no, and stays gone for that reading', () => {
    const { container, rerender, onUse } = show();
    fireEvent.click(screen.getByRole('button', { name: 'No' }));
    expect(container).toBeEmptyDOMElement();
    rerender(<AiScaleOffer canvas={CANVAS} state={done} units="px" onUse={onUse} />);
    expect(container).toBeEmptyDOMElement();
  });

  it.each([
    ['the photo has a scale already', { units: 'mm' as const }],
    ['the AI trace is not done', { state: { ...done, stage: 'starting' as const } }],
    ['the trace is not the AI trace', { state: { ...done, model: false } }],
  ])('offers nothing while %s', (_name, over) => {
    expect(show(over).container).toBeEmptyDOMElement();
  });

  it('offers nothing when the AI read no tape, or marks too close to measure by', () => {
    mocks.scale = null;
    expect(show().container).toBeEmptyDOMElement();
    mocks.scale = { a: { x: 10, y: 20 }, b: { x: 11, y: 20 }, lengthMm: 100 };
    expect(show().container).toBeEmptyDOMElement();
  });
});
