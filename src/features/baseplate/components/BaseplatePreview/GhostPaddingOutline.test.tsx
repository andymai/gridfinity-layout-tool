import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import { GhostPaddingOutline } from './GhostPaddingOutline';

// A Canvas needs a real WebGL context, which jsdom does not have.
vi.mock('@react-three/fiber', () => ({
  useThree: () => ({ invalidate: vi.fn(), size: { width: 800, height: 600 } }),
  useFrame: vi.fn(),
}));

const plate = {
  width: 4,
  depth: 3,
  gridUnitMm: 42,
  gridUnitMmY: 42,
  paddingLeft: 0,
  paddingRight: 0,
  paddingFront: 0,
  paddingBack: 0,
};

const isDrawn = (props: Partial<React.ComponentProps<typeof GhostPaddingOutline>>): boolean =>
  render(
    <GhostPaddingOutline {...plate} isGenerating={false} isFirstBuild={false} {...props} />
  ).container.querySelector('primitive') !== null;

describe('GhostPaddingOutline', () => {
  it('previews new padding while the mesh catches up', () => {
    expect(isDrawn({ isGenerating: true, paddingLeft: 8 })).toBe(true);
  });

  it('stays out of the way of an unpadded plate that already has a mesh', () => {
    expect(isDrawn({ isGenerating: true })).toBe(false);
  });

  it('stands in for a plate with no mesh, padded or not', () => {
    expect(isDrawn({ isGenerating: true, isFirstBuild: true })).toBe(true);
  });

  it('goes away when the build is done', () => {
    expect(isDrawn({ paddingLeft: 8 })).toBe(false);
  });
});
