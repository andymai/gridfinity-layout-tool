import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { SceneShape, SceneTrace } from '@/shared/scanTrace';
import { SHARPEN_OFF } from '../../useServerSharpen';
import { ScanPhoto, type ScanPhotoTrace } from './ScanPhoto';

const IMAGE = { width: 100, height: 50, data: new Uint8ClampedArray(100 * 50 * 4) };

const square = (x: number): SceneShape => {
  const points = [
    { x, y: 10 },
    { x: x + 10, y: 10 },
    { x: x + 10, y: 20 },
    { x, y: 20 },
  ];
  return { imagePoints: points, outputPoints: points };
};

const SCENE: SceneTrace = { shapes: [], units: 'px', card: null, grid: null, reference: null };

const traced = (over: Partial<ScanPhotoTrace> = {}): ScanPhotoTrace => ({
  scene: SCENE,
  shapes: [square(10)],
  other: null,
  keepHoles: false,
  onServer: false,
  redrawing: false,
  ...over,
});

const photo = (trace: ScanPhotoTrace | null, onTap?: (seed: { x: number; y: number }) => void) =>
  render(
    <ScanPhoto
      photoUrl="blob:photo"
      image={IMAGE}
      sharpen={{ ...SHARPEN_OFF, stage: 'done' }}
      trace={trace}
      onTap={onTap}
    />
  );

const box = () => screen.getByRole('img').parentElement as HTMLElement;

describe('ScanPhoto', () => {
  it('hands a tap on, as a share of the photo', () => {
    const onTap = vi.fn();
    photo(traced(), onTap);
    vi.spyOn(box(), 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 50, 200, 100));

    fireEvent.pointerDown(box(), { clientX: 150, clientY: 75 });

    expect(onTap).toHaveBeenCalledWith({ x: 0.25, y: 0.25 });
  });

  it('shows the other trace while Compare is held, and keeps it after a tap', () => {
    let now = 1_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    const { container } = photo(traced({ other: [square(40), square(70)], onServer: true }));
    const outlines = () => container.querySelectorAll('svg path').length;
    const compare = () => screen.getByRole('button', { name: 'Compare' });
    const shown = outlines();

    fireEvent.pointerDown(compare());
    expect(outlines()).toBe(shown + 1);
    now += 600;
    fireEvent.pointerUp(compare());
    fireEvent.click(compare(), { detail: 1 });
    expect(outlines()).toBe(shown);

    fireEvent.pointerDown(compare());
    now += 100;
    fireEvent.pointerUp(compare());
    fireEvent.click(compare(), { detail: 1 });
    expect(outlines()).toBe(shown + 1);
    vi.restoreAllMocks();
  });

  it('draws no outline while only the server traces the photo', () => {
    const { container } = render(
      <ScanPhoto
        photoUrl="blob:photo"
        image={IMAGE}
        sharpen={{ ...SHARPEN_OFF, stage: 'finding' }}
        trace={null}
      />
    );
    expect(container.querySelectorAll('svg path')).toHaveLength(0);
    expect(screen.getAllByText('Finding tools…')).not.toHaveLength(0);
  });

  it('covers the photo while a tool is redrawn', () => {
    const { container } = photo(traced({ redrawing: true }));
    const cover = container.querySelector('.bg-surface\\/40');
    expect(cover).not.toBeNull();
    expect(cover?.querySelector('[role="status"]')).not.toBeNull();
  });
});
