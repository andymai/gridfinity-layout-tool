import { describe, expect, it, vi } from 'vitest';
import type { SceneTrace } from '@/shared/scanTrace';
import { reviewOf, withServed, withSheetResized, type Status } from './scanStatus';

vi.mock('../../paperChoice', () => ({
  withPaperChosen: (scene: SceneTrace) => ({ ...scene, units: 'mm' }),
}));

const IMAGE = { width: 10, height: 10, data: new Uint8ClampedArray(400) };
const PHOTO = { canvas: {} as HTMLCanvasElement, image: IMAGE, photoUrl: 'blob:photo' };

const trace = (): SceneTrace => ({
  shapes: [],
  units: 'px',
  card: null,
  grid: null,
  reference: null,
});

describe('withServed', () => {
  it("puts the server's trace in place of the device's while the reader has not changed it", () => {
    const served = trace();
    const next = withServed(reviewOf(PHOTO, trace(), true), served);
    expect(next).toMatchObject({ kind: 'review', scene: served, served, fromServer: true });
  });

  it("keeps the reader's edit, with the server's trace behind Compare", () => {
    const review = reviewOf(PHOTO, trace(), true);
    const edited = { ...review, scene: trace() };
    const served = trace();

    const next = withServed(edited, served);

    expect(next).toMatchObject({ scene: edited.scene, served, fromServer: false });
  });

  it('waits behind Compare while a redraw is under way', () => {
    const review = { ...reviewOf(PHOTO, trace(), true), resegmenting: true };
    const next = withServed(review, trace());
    expect(next).toMatchObject({ scene: review.scene, fromServer: false });
  });

  it("keeps the device's trace when the server has none", () => {
    const review = reviewOf(PHOTO, trace(), true);
    expect(withServed(review, null)).toBe(review);
  });

  it('shows the trace of a photo only the server traced, or the no-tool error', () => {
    const waiting: Status = { kind: 'serverOnly', ...PHOTO };
    const served = trace();

    expect(withServed(waiting, served)).toMatchObject({
      kind: 'review',
      scene: served,
      device: served,
      served,
      fromServer: true,
      canRefine: true,
      photoUrl: 'blob:photo',
    });
    expect(withServed(waiting, null)).toEqual({
      kind: 'error',
      messageKey: 'scan.error.noObject',
    });
  });

  it('leaves a scan that moved on alone', () => {
    const capture: Status = { kind: 'capture' };
    expect(withServed(capture, trace())).toBe(capture);
  });
});

describe('withSheetResized', () => {
  it('resizes both traces, and an untouched trace stays the one the server may replace', () => {
    const review = reviewOf(PHOTO, trace(), true);
    const next = withSheetResized(review, {});
    expect(next.scene.units).toBe('mm');
    expect(next.device).toBe(next.scene);
    expect(next.served).toBeNull();
  });

  it("resizes the server's trace behind an edit on its own", () => {
    const served = trace();
    const review = { ...reviewOf(PHOTO, trace(), true), scene: trace(), served };
    const next = withSheetResized(review, {});
    expect(next.served).not.toBe(next.scene);
    expect(next.served?.units).toBe('mm');
    expect(next.device.units).toBe('mm');
  });
});
