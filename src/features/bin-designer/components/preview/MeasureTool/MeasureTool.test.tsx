import { beforeEach, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import type * as SharedTool from '@/shared/components/preview/measure/MeasureTool/MeasureTool';
import { useDesignerStore } from '@/features/bin-designer/store';
import { MeasureTool } from './MeasureTool';

vi.mock('@/shared/components/preview/measure/MeasureTool', () => ({
  MeasureTool: ({ measure }: Parameters<typeof SharedTool.MeasureTool>[0]) => (
    <output>{`${measure.mode} ${measure.points.length}`}</output>
  ),
}));

beforeEach(() => useDesignerStore.setState(useDesignerStore.getInitialState()));

it('draws the measurement of the designer', () => {
  render(<MeasureTool modelRef={{ current: null }} highlight="#3b82f6" arrangement="" />);
  act(() => {
    useDesignerStore.getState().setMeasureMode('thickness');
    useDesignerStore.getState().addMeasurePoint({ x: 0, y: 0, z: 0, kind: 'vertex' });
  });
  expect(screen.getByRole('status')).toHaveTextContent('thickness 1');
});

it('ends the measurement when the bin changes', () => {
  render(<MeasureTool modelRef={{ current: null }} highlight="#3b82f6" arrangement="" />);
  act(() => {
    useDesignerStore.getState().addMeasurePoint({ x: 0, y: 0, z: 0, kind: 'vertex' });
  });
  act(() => useDesignerStore.getState().setParam('width', 5));
  expect(screen.getByRole('status')).toHaveTextContent('points 0');
});
