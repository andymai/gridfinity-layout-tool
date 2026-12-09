import { beforeEach, describe, expect, it, vi } from 'vitest';
import { decodedPhoto } from '@/shared/scanTrace';
import type { SceneShape, SceneTrace } from '@/shared/scanTrace';
import { reviewedScan } from './reviewedScan';

vi.mock(import('@/shared/scanTrace'), async (original) => ({
  ...(await original()),
  decodedPhoto: vi.fn(),
}));

const tool = (x: number): SceneShape => {
  const points = [
    { x, y: 10 },
    { x: x + 60, y: 10 },
    { x: x + 60, y: 30 },
  ];
  return { imagePoints: points, outputPoints: points };
};
const kept = tool(10);
const removed = tool(200);
const scene: SceneTrace = {
  shapes: [kept, removed],
  units: 'mm',
  card: null,
  grid: null,
  reference: null,
};
const canvas = { width: 1280, height: 960 } as HTMLCanvasElement;
const file = new Blob(['the file as picked'], { type: 'image/jpeg' });

describe('reviewedScan', () => {
  beforeEach(() => {
    vi.mocked(decodedPhoto).mockReset().mockReturnValue({ blob: file, width: 4032, height: 3024 });
  });

  it('gives the file of the photo and only the tools on screen, in the frame of the canvas', () => {
    expect(reviewedScan(canvas, scene, [kept])).toEqual({
      file,
      scene: { ...scene, shapes: [kept] },
      width: 1280,
      height: 960,
    });
    expect(decodedPhoto).toHaveBeenCalledWith(canvas);
  });

  it('gives no scan with no tool on screen, or with no file for the photo', () => {
    expect(reviewedScan(canvas, scene, [])).toBeNull();
    vi.mocked(decodedPhoto).mockReturnValue(undefined);
    expect(reviewedScan(canvas, scene, [kept])).toBeNull();
  });
});
