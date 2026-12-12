import { describe, expect, it, vi } from 'vitest';
import type * as ScanTrace from '@/shared/scanTrace';
import type { SceneTrace } from '@/shared/scanTrace';
import {
  idle,
  reviewOf,
  runAfterUndo,
  servedOnSheet,
  shownScene,
  snapshotOf,
  switchSide,
  undone,
  withSearch,
  withServed,
  withSheetResized,
  type Status,
} from './scanStatus';

const SHEET = { kind: 'paper' } as unknown as ScanTrace.SceneReference;
const TOOL_LENGTH: ScanTrace.SceneReference = {
  kind: 'ruler',
  ruler: { a: { x: 0, y: 0 }, b: { x: 100, y: 0 }, lengthMm: 150, fromTool: true },
};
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
    const served = trace();
    const next = withServed(review, served) as typeof review;
    expect(next.scene).toBe(review.scene);
    expect(next.parked).toBe(served);
    expect(next.fromServer).toBe(false);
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
    // A server that rests found nothing yet, so the photo stays with its band.
    expect(withServed(waiting, null, true)).toBe(waiting);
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

  it('takes a scale set from a tool’s length back, and leaves the traces as they are', () => {
    const before = reviewOf(PHOTO, trace(), true);
    const served = trace();
    const after = { ...before, scale: TOOL_LENGTH, served };

    const back = undone(after, snapshotOf(before, null, 'scale'), {});

    expect(back.scale).toBeNull();
    expect(back).toMatchObject({ scene: after.scene, served, previous: null });
  });
});

describe('shownScene', () => {
  it('sizes the scene by a scale set from a tool’s length, else by the card size', () => {
    const corners = [
      { x: 0, y: 0 },
      { x: 86, y: 0 },
      { x: 86, y: 54 },
      { x: 0, y: 54 },
    ] as const;
    const tool = [
      { x: 100, y: 10 },
      { x: 186, y: 10 },
      { x: 186, y: 30 },
    ];
    const onCard: SceneTrace = {
      ...trace(),
      shapes: [{ imagePoints: tool, outputPoints: tool }],
      units: 'mm',
      card: { corners, fitness: 1 },
    };
    const review = reviewOf(PHOTO, onCard, true);
    // A card half as long doubles nothing but halves every size.
    const [long, half] = [
      shownScene(review, { longMm: 86, shortMm: 54 }),
      shownScene(review, { longMm: 43, shortMm: 27 }),
    ].map((scene) =>
      Math.abs(scene.shapes[0].outputPoints[1].x - scene.shapes[0].outputPoints[0].x)
    );
    expect(long).toBeCloseTo(86, 3);
    expect(half).toBeCloseTo(43, 3);

    const sized = shownScene({ ...review, scale: TOOL_LENGTH }, { longMm: 85.6, shortMm: 53.98 });
    expect(referenced).toHaveBeenLastCalledWith(review.scene, TOOL_LENGTH);
    expect(sized).toMatchObject({ units: 'mm', reference: TOOL_LENGTH });
  });
});

describe('switchSide', () => {
  const served = trace();
  const shown = () =>
    withServed(reviewOf(PHOTO, trace(), true), served) as ReturnType<typeof reviewOf>;

  it('puts the other side on screen with its edits, and parks the side it replaces', () => {
    const onServer = shown();
    expect(onServer.scene).toBe(served);
    expect(onServer.parked).toBe(onServer.device);

    const onDevice = switchSide(onServer);
    expect(onDevice.scene).toBe(onServer.device);
    expect(onDevice.parked).toBe(served);
    expect(onDevice).toMatchObject({ fromServer: false, chosen: true });

    const edit = trace();
    const back = switchSide({ ...onDevice, scene: edit });
    expect(back.scene).toBe(served);
    expect(back.parked).toBe(edit);
    expect(back.fromServer).toBe(true);
  });

  it('switches nothing without another side, or while a redraw is under way', () => {
    const alone = reviewOf(PHOTO, trace(), true);
    expect(switchSide(alone)).toBe(alone);
    const redrawing = { ...shown(), resegmenting: true };
    expect(switchSide(redrawing)).toBe(redrawing);
  });

  it('keeps a picked side on screen when a redraw ends', () => {
    const picked = { ...switchSide(shown()), resegmenting: true };
    const done = idle(picked);
    expect(done.scene).toBe(picked.device);
    expect(done.fromServer).toBe(false);
  });

  it("undoes an edit back onto its own side, keeping the other side's trace as it is now", () => {
    const onDevice = switchSide(shown());
    const edited = { ...onDevice, scene: trace(), previous: snapshotOf(onDevice, null) };
    const serverEdit = trace();
    const onServer = { ...switchSide(edited), scene: serverEdit };

    const back = undone(onServer, edited.previous, {});

    expect(back.scene).toBe(onDevice.scene);
    expect(back.parked).toBe(serverEdit);
    expect(back.fromServer).toBe(false);
  });

  it('keeps an untouched side the same trace as its original through a sheet change', () => {
    const resized = withSheetResized(switchSide(shown()), { paper: 'a4' });
    expect(resized.parked).toBe(resized.served);
    expect(resized.scene).toBe(resized.device);
  });

  it('starts a new search with no server trace, nothing parked and no side picked', () => {
    const picked = switchSide(shown());
    const scene = trace();
    const next = withSearch(picked, scene, true, snapshotOf(picked, null, 'search'));
    expect(next.scene).toBe(scene);
    expect(next.device).toBe(scene);
    expect(next).toMatchObject({ served: null, parked: null, chosen: false, fromServer: false });
  });

  it('drops a scale set from a tool’s length, which a search finds its own for', () => {
    const scaled = { ...shown(), scale: TOOL_LENGTH };
    const next = withSearch(scaled, trace(), true, snapshotOf(scaled, null, 'search'));
    expect(next.scale).toBeNull();
    expect(undone(next, snapshotOf(scaled, null, 'search'), {}).scale).toBe(TOOL_LENGTH);
  });

  it('gives back the side the reader picked when a search is undone', () => {
    const picked = switchSide(shown());
    const searched = withSearch(picked, trace(), true, snapshotOf(picked, null, 'search'));
    const back = undone(searched, searched.previous ?? snapshotOf(picked, null), {});
    expect(back.scene).toBe(picked.scene);
    expect(back.parked).toBe(served);
    expect(back.chosen).toBe(true);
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
