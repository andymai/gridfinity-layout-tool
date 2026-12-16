import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import { resolvePlacedParts } from '@/shared/types/assemblyPlacement';
import { WorkshopDragTip } from './WorkshopDragTip';

vi.mock('@react-three/drei', () => ({
  Html: ({ children, position }: { children: React.ReactNode; position: number[] }) => (
    <div data-testid="tip" data-position={position.join(' ')}>
      {children}
    </div>
  ),
}));

const BASE = { w: 84, d: 42 };

function tip(mode: 'move' | 'rotate') {
  const store = useDesignerStore.getState();
  store.newDesign('assembly');
  const id = store.addAssemblyPart('post', null);
  if (!id) throw new Error('unreachable');
  store.moveAssemblyPart(id, { x: 12, y: 30.25, rotZDeg: -45 });
  const { structure } = useDesignerStore.getState();
  if (structure?.kind !== 'assembly') throw new Error('unreachable');
  const [placed] = resolvePlacedParts(structure, BASE);
  render(<WorkshopDragTip placed={placed} mode={mode} baseW={BASE.w} baseD={BASE.d} />);
  return { tip: screen.getByTestId('tip'), placed };
}

describe('WorkshopDragTip', () => {
  it('shows the position while a part moves, to a tenth of a millimetre', () => {
    expect(tip('move').tip).toHaveTextContent(/^12, 30\.[23]$/);
  });

  it('shows the angle while a part turns', () => {
    expect(tip('rotate').tip).toHaveTextContent(/^-45°$/);
  });

  it('sits above the part, in scene coordinates with the base at the centre', () => {
    const { tip: shown, placed } = tip('move');
    const [x, y, z] = (shown.dataset.position ?? '').split(' ').map(Number);
    expect([x, y]).toEqual([placed.x - 42, placed.y - 21]);
    expect(z).toBeGreaterThan(placed.topZ);
  });
});
