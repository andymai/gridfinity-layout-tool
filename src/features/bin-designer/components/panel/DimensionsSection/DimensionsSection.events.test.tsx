import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { trackSizeEdit } from '@/shared/analytics/posthog/editorEvents';
import { resetAllStores } from '@/test/testUtils';
import { DimensionsSection } from './DimensionsSection';

vi.mock('@/shared/analytics/posthog/editorEvents', () => ({
  trackSizeEdit: vi.fn(),
  trackViewToolUsed: vi.fn(),
}));

describe('DimensionsSection size events', () => {
  beforeEach(() => {
    resetAllStores();
    vi.mocked(trackSizeEdit).mockClear();
  });

  it.each([
    ['Width', 'width'],
    ['Depth', 'depth'],
    ['Height', 'height'],
    ['Extra wall height', 'extra_wall_height'],
  ])('tells a typed %s from a stepped one', (label, field) => {
    render(<DimensionsSection />);
    const input = screen.getByRole('spinbutton', { name: label });
    fireEvent.change(input, { target: { value: '5' } });
    fireEvent.blur(input);
    fireEvent.click(screen.getByRole('button', { name: `Increase ${label}` }));
    expect(vi.mocked(trackSizeEdit).mock.calls).toEqual([
      ['designer', field, 'in_field'],
      ['designer', field, 'by_button'],
    ]);
  });
});
