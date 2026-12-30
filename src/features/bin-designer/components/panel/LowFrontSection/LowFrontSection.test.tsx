import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import type { BinParams } from '@/features/bin-designer/types';
import type { LowFrontConfig } from '@/features/bin-designer/types/lowFront';
import { LowFrontSection } from './LowFrontSection';

vi.mock('@/i18n', () => ({
  useTranslation:
    () =>
    (key: string, vars?: Record<string, string | number>): string =>
      vars ? `${key} ${Object.values(vars).join(' ')}` : key,
}));

const LOW: LowFrontConfig = { side: 'front', heightMm: 13, angleDeg: 45 };

function setParams(over: Partial<BinParams> = {}): void {
  useDesignerStore.setState({
    params: { ...DEFAULT_BIN_PARAMS, width: 2, depth: 3, height: 6, ...over },
  });
}

const params = (): BinParams => useDesignerStore.getState().params;
const toggle = (): HTMLElement =>
  screen.getByRole('switch', { name: 'binDesigner.lowFront.title' });
const slider = (name: string): HTMLElement =>
  screen.getByRole('slider', { name: `binDesigner.lowFront.${name}` });

beforeEach(() => setParams());

describe('LowFrontSection', () => {
  it('turns on at the front with a 13 mm wall and a 45 degree slope, and keeps the lip', () => {
    render(<LowFrontSection />);
    expect(screen.getByText('settings.experimental')).toBeInTheDocument();
    fireEvent.click(toggle());
    expect(params().lowFront).toEqual(LOW);
    expect(params().base.stackingLip).toBe(true);
  });

  it('starts at half the height that a low bin can keep', () => {
    setParams({ height: 3 });
    render(<LowFrontSection />);
    fireEvent.click(toggle());
    const max = Number(slider('height').getAttribute('aria-valuemax'));
    expect(params().lowFront?.heightMm).toBe(Math.round(max / 2));
    expect(max).toBeLessThan(13);
  });

  it('turns off in one undo step', () => {
    setParams({ lowFront: LOW });
    render(<LowFrontSection />);
    fireEvent.click(toggle());
    expect(params().lowFront).toBeUndefined();
    useDesignerStore.getState().undo();
    expect(params().lowFront).toEqual(LOW);
  });

  it('writes the side and both sliders without losing the other values', () => {
    setParams({ lowFront: LOW });
    render(<LowFrontSection />);
    fireEvent.click(screen.getByRole('radio', { name: 'binDesigner.overhang.side.left' }));
    fireEvent.keyDown(slider('height'), { key: 'ArrowRight' });
    fireEvent.keyDown(slider('angle'), { key: 'ArrowRight' });
    expect(params().lowFront).toEqual({ side: 'left', heightMm: 14, angleDeg: 46 });
  });

  it('shows the height that builds when the bin got shorter than the stored one', () => {
    setParams({ height: 3, lowFront: { ...LOW, heightMm: 60 } });
    render(<LowFrontSection />);
    const height = slider('height');
    expect(height.getAttribute('aria-valuenow')).toBe(height.getAttribute('aria-valuemax'));
    expect(params().lowFront?.heightMm).toBe(60);
  });

  it('says the slope it builds only when the bin is too shallow for the asked one', () => {
    setParams({ lowFront: LOW });
    const { unmount } = render(<LowFrontSection />);
    expect(screen.queryByText(/lowFront\.steepened/)).toBeNull();
    unmount();
    setParams({ depth: 1, lowFront: { ...LOW, angleDeg: 30 } });
    render(<LowFrontSection />);
    expect(screen.getByText(/^binDesigner\.lowFront\.steepened \d+$/)).toBeInTheDocument();
  });

  it('warns about the bin on top only while there is a lip to stack on', () => {
    setParams({ lowFront: LOW });
    const { unmount } = render(<LowFrontSection />);
    expect(screen.getByText('binDesigner.lowFront.stacking')).toBeInTheDocument();
    unmount();
    setParams({ lowFront: LOW, base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: false } });
    render(<LowFrontSection />);
    expect(screen.queryByText('binDesigner.lowFront.stacking')).toBeNull();
  });

  it('locks with a reason on a solid bin, and stays switchable when it was already on', () => {
    const solid = { ...DEFAULT_BIN_PARAMS.base, solid: true };
    setParams({ base: solid });
    const { unmount } = render(<LowFrontSection />);
    expect(toggle()).toBeDisabled();
    unmount();
    setParams({ base: solid, lowFront: LOW });
    render(<LowFrontSection />);
    expect(toggle()).toBeEnabled();
    expect(screen.getByText(/lowFront\.unavailable/)).toBeInTheDocument();
    expect(screen.queryByRole('slider')).toBeNull();
    fireEvent.click(toggle());
    expect(params().lowFront).toBeUndefined();
  });
});
