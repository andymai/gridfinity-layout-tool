import { describe, it, expect, vi } from 'vitest';
import type { ReactNode } from 'react';
import { render, screen } from '@testing-library/react';
import type { AlignmentGuide } from '../geometry';
import { SmartGuides3D } from './SmartGuides3D';
import type * as GuideLines from './smartGuideLines';

vi.mock('@react-three/drei', () => ({
  Html: ({ children, position }: { children: ReactNode; position: readonly number[] }) => (
    <div data-testid="chip" data-position={JSON.stringify(position)}>
      {children}
    </div>
  ),
}));

// react-dom has no <primitive>, so the WebGL lines stay out of this render.
vi.mock('./smartGuideLines', async (importOriginal) => ({
  ...(await importOriginal<typeof GuideLines>()),
  smartGuideLines: () => [],
}));

describe('SmartGuides3D', () => {
  it('labels each matched space with its size in mm', () => {
    const guides: AlignmentGuide[] = [
      { axis: 'x', position: 50, state: 'aligned' },
      { axis: 'x', state: 'gap', from: 20, to: 35, at: 15 },
      { axis: 'y', state: 'gap', from: 40, to: 52.5, at: 70 },
    ];
    render(<SmartGuides3D guides={guides} binWidth={100} binDepth={100} zoom={2} />);

    const chips = screen.getAllByTestId('chip');
    expect(chips.map((chip) => chip.textContent)).toEqual(['15.0mm', '12.5mm']);
    expect(screen.getByText('15.0mm').className).toContain('-translate-y-full');
    expect(screen.getByText('12.5mm').className).not.toContain('-translate-y-full');
  });

  it('shows no chip without a matched space', () => {
    render(
      <SmartGuides3D
        guides={[{ axis: 'y', position: 10, state: 'near' }]}
        binWidth={100}
        binDepth={100}
        zoom={2}
      />
    );
    expect(screen.queryByTestId('chip')).toBeNull();
  });
});
