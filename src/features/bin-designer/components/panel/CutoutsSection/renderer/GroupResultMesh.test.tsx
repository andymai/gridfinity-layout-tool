import { afterEach, describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import polygonClipping from 'polygon-clipping';
import type { Cutout } from '@/features/bin-designer/types';
import * as THREE from 'three';
import { GroupResultMesh } from './GroupResultMesh';
import { ShapeToneContext } from './shapeInteraction';

const member = (overrides: Partial<Cutout>): Cutout => ({
  id: 'c1',
  shape: 'rectangle',
  x: 0,
  y: 0,
  width: 10,
  depth: 10,
  cutDepth: 5,
  rotation: 0,
  cornerRadius: 0,
  label: '',
  groupId: 'g',
  groupOp: 'intersect',
  ...overrides,
});

describe('GroupResultMesh', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('exports a memoized component', () => {
    expect(typeof GroupResultMesh).toBe('object');
    expect(GroupResultMesh.$$typeof).toBeDefined();
  });

  it('renders nothing instead of throwing when the clipper fails', () => {
    vi.spyOn(polygonClipping, 'intersection').mockImplementation(() => {
      throw new Error('Unable to complete output ring');
    });
    const members = [member({ id: 'a' }), member({ id: 'b', x: 5 })];

    const { container } = render(
      <GroupResultMesh members={members} isSelected={false} binColor="#888888" />
    );

    expect(polygonClipping.intersection).toHaveBeenCalled();
    expect(container.innerHTML).toBe('');
  });

  // jsdom renders R3F tags as unknown elements; React keeps their props on the node.
  function fillColor(container: HTMLElement): THREE.Color {
    const node = container.querySelector('meshbasicmaterial');
    if (node === null) throw new Error('no fill material');
    const key = Object.keys(node).find((k) => k.startsWith('__reactProps$'));
    if (key === undefined) throw new Error('no React props on the fill material');
    return (node as unknown as Record<string, { color: THREE.Color }>)[key].color;
  }

  it('draws a raised group lighter than the bin, and a pocket group darker', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const members = [
      member({ id: 'a', groupOp: 'subtract', width: 20, depth: 20 }),
      member({ id: 'b', groupOp: 'subtract', width: 6, depth: 6 }),
    ];
    const bin = new THREE.Color('#808080');
    const raised = render(
      <ShapeToneContext.Provider value="raised">
        <GroupResultMesh members={members} isSelected={false} binColor="#808080" />
      </ShapeToneContext.Provider>
    );
    expect(fillColor(raised.container).r).toBeGreaterThan(bin.r);
    raised.unmount();

    const cut = render(<GroupResultMesh members={members} isSelected={false} binColor="#808080" />);
    expect(fillColor(cut.container).r).toBeLessThan(bin.r);
  });
});
