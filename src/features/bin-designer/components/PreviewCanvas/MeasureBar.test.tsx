import { beforeEach, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useDesignerStore } from '@/features/bin-designer/store';
import { MeasureBar } from './MeasureBar';

beforeEach(() => useDesignerStore.setState(useDesignerStore.getInitialState()));

it('opens and closes with the measuring tool of the designer', () => {
  useDesignerStore.getState().setMeasureActive(true);
  render(<MeasureBar />);
  fireEvent.click(screen.getByRole('button', { name: 'Done' }));
  expect(useDesignerStore.getState().ui.measure.active).toBe(false);
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});
