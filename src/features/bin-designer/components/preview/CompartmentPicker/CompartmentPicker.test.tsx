import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CompartmentPicker } from './CompartmentPicker';

const picker = vi.hoisted(() => ({
  plane: null as { width: number; depth: number; z: number } | null,
}));
vi.mock('./useCompartmentPicker', () => ({
  useCompartmentPicker: () => ({
    plane: picker.plane,
    move: vi.fn(),
    leave: vi.fn(),
    click: vi.fn(),
  }),
}));

describe('CompartmentPicker', () => {
  it('draws nothing without a plane', () => {
    picker.plane = null;
    const { container } = render(<CompartmentPicker />);
    expect(container.firstChild).toBeNull();
  });

  it('lays a plane at the divider tops', () => {
    picker.plane = { width: 80, depth: 60, z: 21 };
    const { container } = render(<CompartmentPicker />);
    expect(container.querySelector('mesh')?.getAttribute('position')).toBe('0,0,21');
    expect(container.querySelector('planegeometry')?.getAttribute('args')).toBe('80,60');
  });
});
