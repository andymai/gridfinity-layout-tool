import { beforeEach, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useDesignerStore } from '@/features/bin-designer/store';
import { MeasureOverlay } from './MeasureOverlay';

beforeEach(() => useDesignerStore.setState(useDesignerStore.getInitialState()));

it('opens and closes with the measuring tool of the designer', () => {
  useDesignerStore.getState().setMeasureActive(true);
  render(<MeasureOverlay />);
  fireEvent.click(screen.getByRole('button', { name: 'Exit the measuring tool' }));
  expect(useDesignerStore.getState().ui.measure.active).toBe(false);
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});
