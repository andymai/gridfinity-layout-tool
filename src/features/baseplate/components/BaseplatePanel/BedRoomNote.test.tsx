import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { BedRoomNote } from '@/features/baseplate/components/BaseplatePanel/BedRoomNote';

const TEXT = 'Only 0.3 mm left to the edge of the print bed. A brim or skirt may not fit.';
const PIECES = [
  { label: 'A1', roomMm: 0.5 },
  { label: 'B1', roomMm: 0.38 },
];

describe('BedRoomNote', () => {
  it('gives the smallest room without a piece name', () => {
    render(<BedRoomNote pieces={PIECES} />);
    expect(screen.getByRole('status')).toHaveTextContent(new RegExp(`^${TEXT}$`));
  });

  it('puts the names of the pieces before the text', () => {
    render(<BedRoomNote pieces={PIECES} named />);
    expect(screen.getByRole('status')).toHaveTextContent(`A1, B1: ${TEXT}`);
  });

  it('shows nothing when no piece is tight', () => {
    const { container } = render(<BedRoomNote pieces={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});
