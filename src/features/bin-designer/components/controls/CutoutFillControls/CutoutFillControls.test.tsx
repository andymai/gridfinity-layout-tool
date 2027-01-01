import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { useDesignerStore } from '@/features/bin-designer/store';
import { GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';
import { speakEnglishInThisTest } from '@/test/mocks/i18nEcho';
import { CutoutFillControls } from './CutoutFillControls';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

const WALL_3U = 21 - GRIDFINITY_SPEC.SOCKET_HEIGHT;

/** A 3u socketed bin walls WALL_3U, so a 4mm offset leaves a WALL_3U − 4 fill. */
function setBin(topOffset: number, fillReference: 'rim' | 'floor'): void {
  useDesignerStore.getState().setParam('height', 3);
  useDesignerStore.getState().updateCutoutConfig({ topOffset, fillReference });
}

const config = () => useDesignerStore.getState().params.cutoutConfig;

describe('CutoutFillControls', () => {
  beforeEach(() => {
    useDesignerStore.setState(useDesignerStore.getInitialState());
  });

  it('measures from the rim by default', () => {
    render(<CutoutFillControls />);
    expect(screen.getByRole('radio', { name: 'binDesigner.cutouts.fillFromRim' })).toBeChecked();
    expect(screen.getByText('binDesigner.cutouts.topOffset')).toBeInTheDocument();
  });

  it('switches the slider to the fill height when measuring from the floor', () => {
    setBin(4, 'floor');
    render(<CutoutFillControls />);
    expect(screen.getByText('binDesigner.cutouts.fillHeight')).toBeInTheDocument();
    expect(screen.queryByText('binDesigner.cutouts.topOffset')).not.toBeInTheDocument();
  });

  it('writes the reference when a segment is clicked', () => {
    render(<CutoutFillControls />);
    fireEvent.click(screen.getByRole('radio', { name: 'binDesigner.cutouts.fillFromFloor' }));
    expect(config().fillReference).toBe('floor');
  });

  it.each([undefined, 'rim', 'floor'] as const)(
    'writes nothing for a click on the reference that is already on (stored: %s)',
    (stored) => {
      const { updateCutoutConfig, undo } = useDesignerStore.getState();
      updateCutoutConfig({ fillReference: stored });
      // An edit and its undo, so that a stray write would clear the redo.
      updateCutoutConfig({ topOffset: 1 });
      undo();
      render(<CutoutFillControls />);
      const before = useDesignerStore.getState();
      expect(before.history.future).toHaveLength(1);

      const group = screen.getByLabelText('binDesigner.cutouts.fillMeasuredFrom');
      fireEvent.click(
        within(group).getByText(
          stored === 'floor'
            ? 'binDesigner.cutouts.fillFromFloor'
            : 'binDesigner.cutouts.fillFromRim'
        )
      );

      const after = useDesignerStore.getState();
      expect(after.history).toEqual(before.history);
      expect(after.generation.epoch).toBe(before.generation.epoch);
      expect(after.params).toBe(before.params);
    }
  );

  it('stores an offset even while the slider shows a fill height', () => {
    // The point of the swap: one stored plane, shown from either end. A second
    // stored number would be a second source of truth for the same surface.
    setBin(4, 'floor');
    render(<CutoutFillControls />);
    const slider = screen.getByRole('slider');
    fireEvent.change(slider, { target: { value: '6' } });
    expect(config().topOffset).toBeCloseTo(WALL_3U - 6, 6);
  });

  it('shows the unselected reading, so the conversion is never hidden', () => {
    setBin(4, 'rim');
    render(<CutoutFillControls />);
    expect(screen.getByText(/fillAboveFloor/)).toBeInTheDocument();
  });

  it.each([
    ['rim', '0.7', '15.55mm above the floor'],
    ['floor', '15.55', '0.7mm below the rim'],
  ] as const)('shows the fill as built under a lip, from the %s', (from, value, other) => {
    speakEnglishInThisTest();
    setBin(0, from);
    render(<CutoutFillControls />);
    expect(screen.getByRole('button', { name: new RegExp(`: ${value}\\b`) })).toBeInTheDocument();
    expect(screen.getByText(new RegExp(other))).toBeInTheDocument();
    expect(screen.getByText(/A stacked bin needs this gap/)).toBeInTheDocument();
    expect(config().topOffset).toBe(0);
  });

  it.each([
    ['rim', '0.5'],
    ['floor', '16'],
  ] as const)('stores no value that the lip hides, from the %s', (from, value) => {
    setBin(0, from);
    render(<CutoutFillControls />);
    const before = useDesignerStore.getState();
    fireEvent.change(screen.getByRole('slider'), { target: { value } });
    expect(useDesignerStore.getState().history).toEqual(before.history);
    expect(config().topOffset).toBe(0);
  });

  it('goes back to the rim for a value that the lip hides', () => {
    setBin(4, 'rim');
    render(<CutoutFillControls />);
    fireEvent.change(screen.getByRole('slider'), { target: { value: '0.5' } });
    expect(config().topOffset).toBe(0);
  });

  it('gives no reason for the gap where the setting asks for one', () => {
    setBin(4, 'rim');
    render(<CutoutFillControls />);
    expect(screen.queryByText('binDesigner.cutouts.fillSeatHint')).not.toBeInTheDocument();
  });

  it('gives the lid magnets as the reason where they hold the fill down', () => {
    setBin(0, 'rim');
    const { params, setParam } = useDesignerStore.getState();
    const retentionMagnet = { ...params.lid.retentionMagnet, depth: 5 };
    setParam('heightUnitMm', 5);
    setParam('height', 6);
    setParam('lid', { ...params.lid, enabled: true, attachment: 'magnetic', retentionMagnet });
    render(<CutoutFillControls />);
    expect(screen.getByText('binDesigner.cutouts.fillMagnetHint')).toBeInTheDocument();
    expect(screen.queryByText('binDesigner.cutouts.fillSeatHint')).not.toBeInTheDocument();
  });

  it('bounds the offset slider short of the wall, so a fill always survives', () => {
    setBin(4, 'rim');
    render(<CutoutFillControls />);
    expect(screen.getByRole('slider')).toHaveAttribute('max', String(WALL_3U - 0.5));
  });
});
