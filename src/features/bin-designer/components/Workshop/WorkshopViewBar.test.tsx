import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import { WorkshopViewBar } from './WorkshopViewBar';

function renderBar(projection: 'perspective' | 'orthographic' = 'perspective') {
  const props = { onPreset: vi.fn(), onFit: vi.fn(), onProjectionToggle: vi.fn() };
  render(<WorkshopViewBar {...props} projection={projection} />);
  return props;
}

describe('WorkshopViewBar', () => {
  beforeEach(() => {
    useDesignerStore.setState(useDesignerStore.getInitialState());
  });

  it.each([
    ['1', 'front'],
    ['2', 'side'],
    ['3', 'top'],
    ['4', 'isometric'],
  ])('asks for the view that shortcut %s shows', (shortcut, preset) => {
    const { onPreset } = renderBar();
    fireEvent.click(screen.getByTitle(new RegExp(`\\(${shortcut}\\)$`)));
    expect(onPreset).toHaveBeenCalledExactlyOnceWith(preset);
  });

  it('goes through the snap pitches and back to the first', () => {
    renderBar();
    const snap = () => screen.getByRole('button', { name: /^[\d.]+mm$/ });
    const seen = [snap().textContent];
    for (let i = 0; i < 3; i++) {
      fireEvent.click(snap());
      seen.push(snap().textContent);
    }
    expect(new Set(seen)).toEqual(new Set(['1mm', '3.5mm', '7mm']));
    expect(seen[3]).toBe(seen[0]);
  });

  it('names the projection in use and asks to change it', () => {
    const { onProjectionToggle } = renderBar('orthographic');
    fireEvent.click(screen.getByRole('button', { name: 'Ortho' }));
    expect(onProjectionToggle).toHaveBeenCalledOnce();
  });
});
