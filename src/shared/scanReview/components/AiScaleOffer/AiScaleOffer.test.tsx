import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { AiScale } from '../../useAiScale';
import { AiScaleOffer } from './AiScaleOffer';

const offer: AiScale = {
  a: { x: 10, y: 20 },
  b: { x: 410, y: 20 },
  lengthMm: 100,
  reference: {
    kind: 'ruler',
    ruler: { a: { x: 10, y: 20 }, b: { x: 410, y: 20 }, lengthMm: 100, fromPhoto: true },
  },
};

describe('AiScaleOffer', () => {
  it('says what the AI read, and gives its ruler on a yes', () => {
    const onUse = vi.fn();
    const onNo = vi.fn();
    render(<AiScaleOffer offer={offer} onUse={onUse} onNo={onNo} />);
    expect(screen.getByRole('group', { name: 'Scale from the photo' })).toHaveTextContent(
      'The AI read 100 mm on a tape or ruler in the photo.'
    );
    fireEvent.click(screen.getByRole('button', { name: 'Use it as the scale' }));
    expect(onUse).toHaveBeenCalledWith(offer.reference);
    expect(onNo).not.toHaveBeenCalled();
  });

  it('tells the caller of a no', () => {
    const onUse = vi.fn();
    const onNo = vi.fn();
    render(<AiScaleOffer offer={offer} onUse={onUse} onNo={onNo} />);
    fireEvent.click(screen.getByRole('button', { name: 'No' }));
    expect(onNo).toHaveBeenCalledTimes(1);
    expect(onUse).not.toHaveBeenCalled();
  });
});
