import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DEFAULT_CUTOUT_GAP_MM, MAX_CUTOUT_GAP_MM } from '@/features/bin-designer/types';
import { CutoutSpacingControls } from './CutoutSpacingControls';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

const spacing = () => useDesignerStore.getState().params.cutoutConfig.spacing;

describe('CutoutSpacingControls', () => {
  beforeEach(() => {
    useDesignerStore.setState(useDesignerStore.getInitialState());
  });

  it('stores no spacing until it is changed', () => {
    render(<CutoutSpacingControls />);
    expect(spacing()).toBeUndefined();
    expect(screen.getByRole('switch', { name: 'binDesigner.cutouts.keepApart' })).not.toBeChecked();
  });

  it('keeps cutouts apart at the default gap, measured from the feature edge', () => {
    render(<CutoutSpacingControls />);
    fireEvent.click(screen.getByRole('switch', { name: 'binDesigner.cutouts.keepApart' }));
    expect(spacing()).toEqual({
      keepApart: true,
      gapMm: DEFAULT_CUTOUT_GAP_MM,
      measureFrom: 'feature',
    });
  });

  it('measures from the hole edge when that segment is picked', () => {
    render(<CutoutSpacingControls />);
    fireEvent.click(screen.getByRole('radio', { name: 'binDesigner.cutouts.spacingHoleEdge' }));
    expect(spacing()?.measureFrom).toBe('hole');
  });

  it('holds a typed gap to the largest the rule allows', () => {
    render(<CutoutSpacingControls />);
    const field = screen.getByRole('spinbutton', { name: 'binDesigner.cutouts.spacingGap' });
    fireEvent.change(field, { target: { value: '99' } });
    fireEvent.blur(field);
    expect(spacing()?.gapMm).toBe(MAX_CUTOUT_GAP_MM);
  });
});
