import { beforeEach, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import type * as SharedTool from '@/shared/components/preview/measure/MeasureTool/MeasureTool';
import { useDesignerStore } from '@/features/bin-designer/store';
import type {
  GenerationResult,
  SplitPieceMeshEntry,
} from '@/features/bin-designer/types/generation';
import { mm } from '@/core/types';
import { useSettingsStore } from '@/core/store/settings';
import { useLayoutStore } from '@/core/store/layout';
import { resetAllStores } from '@/test/testUtils';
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

type Settings = ReturnType<typeof useSettingsStore.getState>['settings'];
const changeSettings = (change: (settings: Settings) => Settings): void =>
  useSettingsStore.setState((s) => ({ settings: change(s.settings) }));

beforeEach(() => {
  resetAllStores();
  useDesignerStore.setState(useDesignerStore.getInitialState());
});

it('draws the measurement of the designer', () => {
  render(
    <MeasureTool modelRef={{ current: null }} highlight="#3b82f6" inPieces={false} arrangement="" />
  );
  act(() => {
    useDesignerStore.getState().setMeasureMode('thickness');
    useDesignerStore.getState().addMeasurePoint({ x: 0, y: 0, z: 0, kind: 'vertex' });
  });
  expect(screen.getByRole('status')).toHaveTextContent('thickness 1');
});

it.each([
  ['a bin', () => useDesignerStore.getState().setParam('width', 5)],
  ['a tool rack', () => useDesignerStore.setState({ structure: { ...RACK, finHeight: 60 } })],
  [
    'the nozzle',
    () =>
      changeSettings((s) => ({ ...s, printSettings: { ...s.printSettings, nozzleSizeMm: 0.8 } })),
  ],
  ['the way that bins are split', () => changeSettings((s) => ({ ...s, splitMode: 'gridLines' }))],
  [
    'the print bed',
    () => useLayoutStore.setState((s) => ({ layout: { ...s.layout, printBedSize: mm(180) } })),
  ],
])('ends the measurement when %s changes', (_kind, edit) => {
  render(
    <MeasureTool modelRef={{ current: null }} highlight="#3b82f6" inPieces={false} arrangement="" />
  );
  act(() => {
    useDesignerStore.getState().addMeasurePoint({ x: 0, y: 0, z: 0, kind: 'vertex' });
  });
  act(edit);
  expect(screen.getByRole('status')).toHaveTextContent('points 0');
});

it('ends a measurement when a pocket that was still loading arrives, and not for a finer mesh', () => {
  const store = useDesignerStore;
  const build = (pendingCutouts?: string[]): void =>
    store.setState((s) => ({
      generation: { ...s.generation, mesh: { pendingCutouts } as GenerationResult },
    }));
  build(['a']);
  render(
    <MeasureTool modelRef={{ current: null }} highlight="#3b82f6" inPieces={false} arrangement="" />
  );
  act(() => store.getState().addMeasurePoint({ x: 0, y: 0, z: 0, kind: 'vertex' }));
  act(() => build(['a']));
  expect(screen.getByRole('status')).toHaveTextContent('points 1');
  act(() => build());
  expect(screen.getByRole('status')).toHaveTextContent('points 0');
});

it('ends a measurement on the whole bin when its pieces take its place', () => {
  const props = { modelRef: { current: null }, highlight: '#3b82f6', arrangement: '' };
  const { rerender } = render(<MeasureTool {...props} inPieces={false} />);
  act(() => useDesignerStore.getState().addMeasurePoint({ x: 0, y: 0, z: 0, kind: 'vertex' }));
  rerender(<MeasureTool {...props} inPieces />);
  expect(screen.getByRole('status')).toHaveTextContent('points 0');
});

it('ends a measurement on the old pieces when the new ones arrive', () => {
  const store = useDesignerStore;
  const pieces = (triangles: number): SplitPieceMeshEntry[] => [
    { mesh: { indices: new Uint32Array(3 * triangles) } } as SplitPieceMeshEntry,
  ];
  store.getState().setSplitPieceMeshes(pieces(1));
  render(<MeasureTool modelRef={{ current: null }} highlight="#3b82f6" inPieces arrangement="" />);
  act(() => store.getState().setParam('width', 9));
  act(() => {
    store.setState((s) => ({ generation: { ...s.generation, mesh: {} as GenerationResult } }));
  });
  act(() => store.getState().addMeasurePoint({ x: 0, y: 0, z: 0, kind: 'vertex' }));
  expect(screen.getByRole('status')).toHaveTextContent('points 1');
  act(() => store.getState().setSplitPieceMeshes(pieces(2)));
  expect(screen.getByRole('status')).toHaveTextContent('points 0');
});

it.each([
  ['ends a measurement on an old lid when only the pieces are new', { lidMesh: {} }, 0],
  ['keeps a measurement on new pieces when nothing else is in the scene', {}, 1],
])('%s', (_, parts, left) => {
  const store = useDesignerStore;
  const build = (): void =>
    store.setState((s) => ({
      generation: { ...s.generation, mesh: { ...parts } as GenerationResult },
    }));
  const pieces = (): SplitPieceMeshEntry[] => [{ mesh: {} } as SplitPieceMeshEntry];
  build();
  store.getState().setSplitPieceMeshes(pieces());
  render(<MeasureTool modelRef={{ current: null }} highlight="#3b82f6" inPieces arrangement="" />);
  act(() => store.getState().setParam('width', 9));
  act(() => store.getState().setSplitPieceMeshes(pieces()));
  act(() => store.getState().addMeasurePoint({ x: 0, y: 0, z: 0, kind: 'vertex' }));
  act(build);
  expect(screen.getByRole('status')).toHaveTextContent(`points ${left}`);
});
