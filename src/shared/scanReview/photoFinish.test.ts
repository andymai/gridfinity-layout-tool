import { describe, expect, it } from 'vitest';
import type { Point } from '@/shared/scanTrace';
import { cardScene, toolEdge } from '@/shared/scanTrace/testing/cardScene';
import { finishPhoto, preparePhoto } from './photoFinish';

const SENT = { width: 720, height: 520 };
// What the GPU service answers: the tool's true edge, in the pixels of the photo it was sent.
const gpuReply = (tools: readonly Point[][]) => ({
  width: SENT.width,
  height: SENT.height,
  tools: tools.map((outline) => ({ outline: outline.map((p) => [p.x * 2, p.y * 2]), holes: [] })),
});
const SMOOTH_OFF = { smooth: false } as const;

describe('preparePhoto', () => {
  it('asks the service to look inside the reference and at the colour pass tools, in the sent pixels', () => {
    const prepared = preparePhoto(cardScene(true), SENT, { trace: SMOOTH_OFF });

    expect(prepared.reference?.kind).toBe('card');
    expect(prepared.ask?.hints).toHaveLength(1);
    const [x0, , x1, y1] = prepared.ask?.hints[0] ?? [];
    const tool = toolEdge();
    expect(x0).toBeLessThanOrEqual(Math.min(...tool.map((p) => p.x)) * 2 + 4);
    expect(y1).toBeGreaterThanOrEqual(Math.max(...tool.map((p) => p.y)) * 2 - 4);
    expect(x1 - x0).toBeGreaterThan(20);
  });
});

describe('finishPhoto', () => {
  it('sizes the outlines of the service by the card in the photo, as the scan page sends them', () => {
    const image = cardScene(true);
    const prepared = preparePhoto(image, SENT, { trace: SMOOTH_OFF });

    const finished = finishPhoto(image, prepared, gpuReply([toolEdge()]));

    if (finished === null || finished === 'none') throw new Error(String(finished));
    expect(finished.units).toBe('mm');
    expect(finished.scale).toBe('card');
    expect(finished.svg).toMatch(/^<svg [^>]*data-scan-units="mm" data-scan-scale="card"/);
    expect(finished.svg.match(/<path /g)).toHaveLength(1);
    expect(finished.tools).toHaveLength(1);
    expect(Math.abs(finished.tools[0].long - 45)).toBeLessThan(2.5);
    expect(Math.abs(finished.tools[0].short - 25)).toBeLessThan(2.5);
    const xs = finished.tools[0].points.map(([x]) => x);
    expect(Math.min(...xs)).toBeGreaterThan(0);
    expect(Math.max(...xs)).toBeLessThanOrEqual(image.width);
  });

  it('leaves a photo with no reference in its own pixels, with no scale', () => {
    const image = cardScene(false);
    const prepared = preparePhoto(image, SENT, { trace: SMOOTH_OFF });

    const finished = finishPhoto(image, prepared, gpuReply([toolEdge()]));

    if (finished === null || finished === 'none') throw new Error(String(finished));
    expect(finished.units).toBe('px');
    expect(finished.scale).toBeNull();
    expect(finished.svg).not.toContain('data-scan-units');
  });

  it('keeps the colour pass when the service finds no tool or does not trace the photo', () => {
    const image = cardScene(true);
    const prepared = preparePhoto(image, SENT, { trace: SMOOTH_OFF });

    for (const reply of [gpuReply([]), null]) {
      const finished = finishPhoto(image, prepared, reply);
      if (finished === null || finished === 'none') throw new Error(String(finished));
      expect(finished.tools).toHaveLength(1);
      expect(finished.units).toBe('mm');
    }
  });

  it('gives null for a reply that is not the service shape, and none when nothing is traced', () => {
    const image = cardScene(true);
    const prepared = preparePhoto(image, SENT, { trace: SMOOTH_OFF });
    expect(finishPhoto(image, prepared, { width: 720, tools: 'x' })).toBeNull();

    const blank = { width: 40, height: 30, data: new Uint8ClampedArray(40 * 30 * 4).fill(20) };
    expect(finishPhoto(blank, preparePhoto(blank, SENT), gpuReply([]))).toBe('none');
  });
});
