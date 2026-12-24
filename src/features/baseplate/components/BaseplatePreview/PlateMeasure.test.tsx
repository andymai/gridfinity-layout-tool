import { expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type * as SharedTool from '@/shared/components/preview/measure/MeasureTool/MeasureTool';
import { createMeasureStore } from '@/shared/components/preview/measure/measureStore';
import { PlateMeasureOverlay, PlateMeasureTool } from './PlateMeasure';

vi.mock('@/shared/components/preview/measure/MeasureTool', () => ({
  MeasureTool: ({ measure }: Parameters<typeof SharedTool.MeasureTool>[0]) => (
    <output>{measure.points.length}</output>
  ),
}));

it('draws and shows one measurement', () => {
  const store = createMeasureStore();
  render(
    <>
      <PlateMeasureTool store={store} modelRef={{ current: null }} highlight="#3b82f6" />
      <PlateMeasureOverlay store={store} />
    </>
  );
  act(() => {
    store.actions.setActive(true);
    store.actions.addPoint({ x: 0, y: 0, z: 0, kind: 'vertex' });
    store.actions.addPoint({ x: 42, y: 0, z: 0, kind: 'vertex' });
  });
  expect(screen.getByRole('status')).toHaveTextContent('2');
  expect(screen.getByText('42 mm')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Exit the measuring tool' }));
  expect(store.actions.now().active).toBe(false);
});
