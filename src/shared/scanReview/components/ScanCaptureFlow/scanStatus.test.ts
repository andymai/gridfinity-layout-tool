import { describe, expect, it, vi } from 'vitest';
import type * as ScanTrace from '@/shared/scanTrace';
import type { SceneTrace } from '@/shared/scanTrace';
import {
  idle,
  reviewOf,
  runAfterUndo,
  servedOnSheet,
  snapshotOf,
  switchSide,
  undone,
  withServed,
  withSheetResized,
  type Status,
} from './scanStatus';

const SHEET = { kind: 'paper' } as unknown as ScanTrace.SceneReference;
const mocks = vi.hoisted(() => ({ detected: vi.fn(), referenced: vi.fn() }));
const { detected, referenced } = mocks;

vi.mock('../../paperChoice', () => ({
  withPaperChosen: (scene: SceneTrace, _image: unknown, options: unknown) => {
    mocks.detected(options);
    return { ...scene, units: 'mm', reference: SHEET };
  },
}));

vi.mock('@/shared/scanTrace', async (importOriginal) => ({
  ...(await importOriginal<typeof ScanTrace>()),
  withReference: (scene: SceneTrace, reference: unknown) => {
    mocks.referenced(scene, reference);
    return { ...scene, units: 'mm', reference };
  },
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

  it("keeps the reader's edit, with the server's trace on the other side", () => {
    const review = reviewOf(PHOTO, trace(), true);
    const edited = { ...review, scene: trace() };
    const served = trace();

    const next = withServed(edited, served);

    expect(next).toMatchObject({ scene: edited.scene, served, parked: served, fromServer: false });
  });

  it('waits on the other side while a redraw is under way', () => {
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

  it("resizes the server's trace behind an edit on its own, by the sheet found once", () => {
    detected.mockClear();
    referenced.mockClear();
    const served = trace();
    const review = { ...reviewOf(PHOTO, trace(), true), scene: trace(), served };
    const next = withSheetResized(review, {});
    expect(next.served).not.toBe(next.scene);
    expect(next.served?.units).toBe('mm');
    expect(next.device.units).toBe('mm');
    expect(detected).toHaveBeenCalledTimes(1);
    expect(referenced).toHaveBeenCalledWith(served, SHEET);
  });
});

describe('servedOnSheet', () => {
  it('sizes the server trace by the sheet the reader chose while it worked', () => {
    detected.mockClear();
    const review = reviewOf(PHOTO, trace(), true);
    expect(servedOnSheet(review, trace(), { paper: 'letter' })?.units).toBe('mm');
    expect(detected).toHaveBeenCalledWith({ paper: 'letter' });
    expect(detected).toHaveBeenCalledTimes(1);
  });

  it('leaves it as it came without a sheet choice, or without a trace', () => {
    detected.mockClear();
    const review = reviewOf(PHOTO, trace(), true);
    const served = trace();
    expect(servedOnSheet(review, served, null)).toBe(served);
    expect(servedOnSheet(review, null, { paper: 'letter' })).toBeNull();
    expect(detected).not.toHaveBeenCalled();
  });
});

describe('idle', () => {
  it("puts a server trace that waited on a failed redraw in the device's place", () => {
    const review = { ...reviewOf(PHOTO, trace(), true), resegmenting: true };
    const served = trace();
    const waited = withServed(review, served);
    expect(waited).toMatchObject({ scene: review.scene });

    expect(idle(waited as typeof review)).toMatchObject({
      scene: served,
      fromServer: true,
      resegmenting: false,
    });
  });

  it("keeps the reader's edit", () => {
    const edited = { ...reviewOf(PHOTO, trace(), true), scene: trace(), served: trace() };
    expect(idle(edited).scene).toBe(edited.scene);
  });
});

describe('undone', () => {
  it('puts back the traces that a change of the search replaced', () => {
    const before = { ...reviewOf(PHOTO, trace(), true), served: trace() };
    const after = reviewOf(PHOTO, trace(), true);

    const back = undone(after, snapshotOf(before, 'a4', 'search'), {});

    expect(back).toMatchObject({
      scene: before.scene,
      device: before.device,
      served: before.served,
    });
  });

  it("keeps a server trace that came after a tap, behind the reader's earlier trace", () => {
    const before = reviewOf(PHOTO, trace(), true);
    const served = trace();
    const after = { ...before, scene: trace(), served };

    const back = undone(after, snapshotOf(before, null), {});

    expect(back).toMatchObject({ scene: before.scene, device: before.device, served });
  });

  it('gives a sheet size back to every trace, a server trace that came after too', () => {
    const served = trace();
    const after = { ...reviewOf(PHOTO, trace(), true), served };

    const back = undone(after, snapshotOf(after, 'letter', 'sheet'), { paper: 'a4' });

    expect(detected).toHaveBeenLastCalledWith({ paper: 'a4' });
    expect(back.device).toBe(back.scene);
    expect(back.served?.reference).toBe(SHEET);
  });
});

describe('switchSide', () => {
  const served = trace();
  const shown = () =>
    withServed(reviewOf(PHOTO, trace(), true), served) as ReturnType<typeof reviewOf>;

  it('puts the other side on screen with its edits, and parks the side it replaces', () => {
    const onServer = shown();
    expect(onServer).toMatchObject({ scene: served, fromServer: true });

    const onDevice = switchSide(onServer);
    expect(onDevice).toMatchObject({
      scene: onServer.device,
      parked: served,
      fromServer: false,
      chosen: true,
    });

    const edited = { ...onDevice, scene: trace() };
    expect(switchSide(edited)).toMatchObject({
      scene: served,
      parked: edited.scene,
      fromServer: true,
    });
  });

  it('switches nothing without another side, or while a redraw is under way', () => {
    const alone = reviewOf(PHOTO, trace(), true);
    expect(switchSide(alone)).toBe(alone);
    const redrawing = { ...shown(), resegmenting: true };
    expect(switchSide(redrawing)).toBe(redrawing);
  });

  it('keeps a picked side on screen when a redraw ends', () => {
    const picked = { ...switchSide(shown()), resegmenting: true };
    expect(idle(picked)).toMatchObject({ scene: picked.device, fromServer: false });
  });

  it("undoes an edit back onto its own side, keeping the other side's trace as it is now", () => {
    const onDevice = switchSide(shown());
    const edited = { ...onDevice, scene: trace(), previous: snapshotOf(onDevice, null) };
    const onServer = switchSide(edited);

    const back = undone(onServer, edited.previous, {});

    expect(back).toMatchObject({ scene: onDevice.scene, parked: served, fromServer: false });
  });

  it('keeps an untouched side the same trace as its original through a sheet change', () => {
    const resized = withSheetResized(switchSide(shown()), { paper: 'a4' });
    expect(resized.parked).toBe(resized.served);
    expect(resized.scene).toBe(resized.device);
  });
});

describe('runAfterUndo', () => {
  it('keeps the run for an edit or a sheet size', () => {
    const review = reviewOf(PHOTO, trace(), true);
    expect(runAfterUndo(snapshotOf(review, null), review, {})).toEqual({ kind: 'keep' });
    expect(runAfterUndo(snapshotOf(review, 'a4', 'sheet'), review, {})).toEqual({ kind: 'keep' });
  });

  it('shows the server trace again for an undone search whose trace came', () => {
    const back = { ...reviewOf(PHOTO, trace(), true), served: trace() };
    expect(runAfterUndo(snapshotOf(back, 'a4', 'search'), back, {})).toEqual({
      kind: 'restore',
      scene: back.served,
    });
  });

  it('starts a run again for the search it goes back to, when that had no server trace', () => {
    const back = reviewOf(PHOTO, trace(), true);
    const run = runAfterUndo(snapshotOf(back, 'off', 'search'), back, { paper: 'off' });
    expect(run).toMatchObject({
      kind: 'start',
      input: {
        hints: back.device.shapes,
        reference: back.device.reference,
        foundByItself: false,
        options: { paper: 'off' },
      },
    });
  });
});
