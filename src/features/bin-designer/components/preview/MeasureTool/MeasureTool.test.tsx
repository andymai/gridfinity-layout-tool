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

const RACK = {
  kind: 'toolRack',
  floorThickness: 3,
  finAngleDeg: 20,
  finThickness: 2,
  finHeight: 40,
  slotInsetMm: 5,
  backRail: { enabled: false, height: 0, thickness: 0 },
} as const;

beforeEach(() => useDesignerStore.setState(useDesignerStore.getInitialState()));

it('draws the measurement of the designer', () => {
  render(<MeasureTool modelRef={{ current: null }} highlight="#3b82f6" arrangement="" />);
  act(() => {
    useDesignerStore.getState().setMeasureMode('thickness');
    useDesignerStore.getState().addMeasurePoint({ x: 0, y: 0, z: 0, kind: 'vertex' });
  });
  expect(screen.getByRole('status')).toHaveTextContent('thickness 1');
});

it.each([
  ['a bin', () => useDesignerStore.getState().setParam('width', 5)],
  ['a tool rack', () => useDesignerStore.setState({ structure: { ...RACK, finHeight: 60 } })],
])('ends the measurement when %s changes', (_kind, edit) => {
  render(<MeasureTool modelRef={{ current: null }} highlight="#3b82f6" arrangement="" />);
  act(() => {
    useDesignerStore.getState().addMeasurePoint({ x: 0, y: 0, z: 0, kind: 'vertex' });
  });
  act(edit);
  expect(screen.getByRole('status')).toHaveTextContent('points 0');
});
