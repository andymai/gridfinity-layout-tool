import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/react';
import { PlacementLoading } from './PlacementLoading';

describe('PlacementLoading', () => {
  it('covers the grid and keeps a press from the grid under it', () => {
    const onGridPress = vi.fn();
    const { container } = render(
      <div onPointerDown={onGridPress}>
        <PlacementLoading />
      </div>
    );
    const cover = container.querySelector('[data-placement-loading]');
    expect(cover).toHaveClass('absolute', 'inset-0');
    if (cover !== null) fireEvent.pointerDown(cover);
    expect(onGridPress).not.toHaveBeenCalled();
  });
});
