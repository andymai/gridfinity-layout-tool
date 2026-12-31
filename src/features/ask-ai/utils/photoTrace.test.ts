import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  PHOTO_OUTLINE_LIMITS,
  formatReadPhotoOutlines,
  readPhotoOutlinesData,
} from '@/agent/contract';
import { err, ok } from '@/core/result';
import { traceAll } from '@/shared/scanReview/scanFlow';
import { useServerTrace } from '@/shared/scanReview/serverTraceConsent';
import { decodeImageToCanvas } from '@/shared/scanTrace';
import type { Point, SceneReference, SceneShape, SceneTrace } from '@/shared/scanTrace';
import { originalOf } from './askAiPhoto';
import { keepPhotoOutlines, photoOutline, photoOutlinesRevision } from './photoOutlineStore';
import { sharpened, wakeServer } from './photoServerTrace';
import {
  keepScanTrace,
  outlinesOf,
  photoKey,
  pocketOutlines,
  readPhotoOutlines,
} from './photoTrace';

vi.mock(import('./photoServerTrace'), () => ({ sharpened: vi.fn(), wakeServer: vi.fn() }));
vi.mock(import('./askAiPhoto'), async (original) => ({
  ...(await original()),
  originalOf: vi.fn(),
}));

vi.mock(import('@/shared/scanReview/scanFlow'), async (original) => ({
  ...(await original()),
  traceAll: vi.fn(),
}));
vi.mock(import('@/shared/scanTrace'), async (original) => ({
  ...(await original()),
  decodeImageToCanvas: vi.fn(),
  imageDataFromCanvas: vi.fn(),
}));

const FRAME = { width: 1000, height: 500 };
const box = (x: number, y: number, w: number, h: number): Point[] => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + h },
  { x, y: y + h },
];
const PAPER_SHEET = {
  corners: box(0, 0, 1000, 500) as [Point, Point, Point, Point],
  widthMm: 297,
  heightMm: 210,
};
const PAPER: SceneReference = { kind: 'paper', paper: PAPER_SHEET };
/** A tool whose outline is `w` by `h` in the scene's unit, at a place in the picture. */
const tool = (w: number, h: number, at: Point[] = box(100, 200, 400, 100)): SceneShape => ({
  imagePoints: at,
  outputPoints: box(0, 0, w, h),
});
const scene = (shapes: SceneShape[], reference: SceneReference | null = PAPER): SceneTrace => ({
  shapes,
  units: reference === null ? 'px' : 'mm',
  card: null,
  grid: null,
  reference,
});

describe('outlinesOf', () => {
  it('gives each tool its sides in mm and in pixels, and its place in percent of the photo', () => {
    const data = outlinesOf(
      scene([tool(160.24, 52.06), tool(20, 30, box(700, 50, 60, 40))]),
      FRAME
    );

    expect(data).toEqual({
      photo: {
        widthPx: 1000,
        heightPx: 500,
        scale: { kind: 'paper', box: [0, 0, 100, 100], paperMm: [297, 210] },
        tools: [
          {
            id: 't1',
            longPx: 400,
            shortPx: 100,
            longMm: 160.2,
            shortMm: 52.1,
            box: [10, 40, 50, 60],
            holes: 0,
          },
          {
            id: 't2',
            longPx: 60,
            shortPx: 40,
            longMm: 30,
            shortMm: 20,
            box: [70, 10, 76, 18],
            holes: 0,
          },
        ],
        found: 2,
      },
    });
    expect(readPhotoOutlinesData.safeParse(data).success).toBe(true);
  });

  it('gives the sides in pixels alone when nothing in the photo gives a scale', () => {
    const data = outlinesOf(scene([tool(812.4, 240.6, box(100, 100, 812.4, 240.6))], null), FRAME);

    expect(data.photo?.scale).toBeNull();
    expect(data.photo?.tools).toEqual([
      { id: 't1', longPx: 812, shortPx: 241, box: [10, 20, 91.2, 68.1], holes: 0 },
    ]);
    expect(readPhotoOutlinesData.safeParse(data).success).toBe(true);
  });

  it('says where the bank card lies, and names a scale with no place by its kind alone', () => {
    const corners = box(480, 100, 90, 60) as [Point, Point, Point, Point];
    const card: SceneReference = { kind: 'card', card: { corners, fitness: 0.95 } };
    const ruler: SceneReference = {
      kind: 'ruler',
      ruler: { a: { x: 0, y: 0 }, b: { x: 100, y: 0 }, lengthMm: 50 },
    };

    expect(outlinesOf(scene([tool(40, 10)], card), FRAME).photo?.scale).toEqual({
      kind: 'card',
      box: [48, 20, 57, 32],
      area: 1.1,
    });
    expect(outlinesOf(scene([tool(40, 10)], ruler), FRAME).photo?.scale).toEqual({ kind: 'ruler' });
  });

  it('gives the paper its long side first, as the app read it', () => {
    const upright: SceneReference = {
      kind: 'paper',
      paper: { ...PAPER_SHEET, widthMm: 215.9, heightMm: 279.4 },
    };

    expect(outlinesOf(scene([tool(40, 10)], upright), FRAME).photo?.scale).toMatchObject({
      paperMm: [279.4, 215.9],
    });
  });

  it('keeps the largest tools up to the limit, and says how many it found', () => {
    const many = Array.from({ length: PHOTO_OUTLINE_LIMITS.TOOLS + 3 }, (_, index) =>
      tool(100 - index, 10)
    );

    const data = outlinesOf(scene(many), FRAME);

    expect(data.photo?.tools).toHaveLength(PHOTO_OUTLINE_LIMITS.TOOLS);
    expect(data.photo?.tools.at(-1)).toMatchObject({ id: 't12', longMm: 89 });
    expect(data.photo?.found).toBe(PHOTO_OUTLINE_LIMITS.TOOLS + 3);
  });

  it('counts the holes that are wide enough for a pocket, and marks an outline cut at the paper', () => {
    const ring: SceneShape = {
      ...tool(60, 60),
      holes: [
        { imagePoints: box(0, 0, 1, 1), outputPoints: box(10, 10, 30, 30) },
        { imagePoints: box(0, 0, 1, 1), outputPoints: box(50, 50, 1, 1) },
      ],
      offSheet: true,
    };

    const [cut, whole] = outlinesOf(scene([ring, tool(40, 10)]), FRAME).photo?.tools ?? [];

    expect(cut).toMatchObject({ holes: 1, cutAtSheet: true });
    expect(whole).not.toHaveProperty('cutAtSheet');
  });

  it('holds each number in the bounds of the read', () => {
    const data = outlinesOf(
      scene([tool(PHOTO_OUTLINE_LIMITS.SIZE_MM * 3, 10, box(-50, -20, 2000, 900))]),
      FRAME
    );

    expect(data.photo?.tools[0]).toMatchObject({
      longMm: PHOTO_OUTLINE_LIMITS.SIZE_MM,
      box: [0, 0, 100, 100],
    });
    expect(readPhotoOutlinesData.safeParse(data).success).toBe(true);
  });

  it('leaves out an outline with no area or of a few pixels, and finds no tool when each one is such', () => {
    const flat = [
      { x: 0, y: 0 },
      { x: 5, y: 0 },
    ];
    const line: SceneShape = { imagePoints: box(0, 0, 10, 10), outputPoints: flat };
    const dot: SceneShape = { imagePoints: flat, outputPoints: box(0, 0, 10, 10) };

    const speck = tool(0.4, 0.1, box(210, 310, 7, 1));
    const small = tool(3, 1, box(210, 310, 8, 2));

    expect(outlinesOf(scene([line, dot, speck, tool(40, 10)]), FRAME).photo).toMatchObject({
      tools: [{ id: 't1', longMm: 40 }],
      found: 1,
    });
    expect(outlinesOf(scene([small]), FRAME).photo?.tools).toHaveLength(1);
    expect(outlinesOf(scene([line]), FRAME)).toEqual({ photo: null, missing: 'noTool' });
    expect(outlinesOf(scene([]), FRAME)).toEqual({ photo: null, missing: 'noTool' });
  });

  it('gives no sizes for a scene whose unit and scale disagree', () => {
    const failed = { photo: null, missing: 'failed' };

    expect(outlinesOf({ ...scene([tool(40, 10)], null), units: 'mm' }, FRAME)).toEqual(failed);
    expect(outlinesOf({ ...scene([tool(40, 10)]), units: 'px' }, FRAME)).toEqual(failed);
  });

  it('gives no trace for a picture with no size', () => {
    expect(outlinesOf(scene([tool(40, 10)]), { width: 0, height: 0 })).toEqual({
      photo: null,
      missing: 'failed',
    });
  });
});

describe('pocketOutlines', () => {
  it('gives each tool of the read its outline, under the id of the read and in the unit of the scene', () => {
    const outlines = pocketOutlines(
      scene([tool(160, 52), tool(20, 30, box(700, 50, 60, 40))]),
      FRAME
    );

    expect([...outlines.keys()]).toEqual(['t1', 't2']);
    expect(outlines.get('t1')).toMatchObject({ units: 'mm', long: 160 });
    expect(outlines.get('t2')).toMatchObject({ units: 'mm', long: 30 });
    expect(pocketOutlines(scene([tool(400, 100)], null), FRAME).get('t1')).toMatchObject({
      units: 'px',
      long: 400,
    });
  });

  it('counts the ids as the read does, past an outline that the read leaves out', () => {
    const speck = tool(1, 1, box(5, 5, 3, 3));
    const found = scene([speck, tool(160, 52)]);

    expect(outlinesOf(found, FRAME).photo?.tools.map((listed) => listed.id)).toEqual(['t1']);
    expect([...pocketOutlines(found, FRAME).entries()]).toMatchObject([['t1', { long: 160 }]]);
  });

  it('keeps no outline past the tools that the read shows', () => {
    const many = Array.from({ length: PHOTO_OUTLINE_LIMITS.TOOLS + 3 }, () => tool(160, 52));

    expect(pocketOutlines(scene(many), FRAME).size).toBe(PHOTO_OUTLINE_LIMITS.TOOLS);
  });
});

describe('photoKey', () => {
  it('names a photo by six hex digits of a hash of its data', () => {
    expect(photoKey('abc')).toBe('1a47e9');
    expect(photoKey('')).toBe('811c9d');
    expect(photoKey('abd')).not.toBe(photoKey('abc'));
  });
});

describe('readPhotoOutlines', () => {
  const canvas = { width: 1000, height: 500 } as HTMLCanvasElement;
  const photo = () => ({ data: btoa('jpeg bytes'), width: 1000, height: 500 });
  const traced = ok({ scene: scene([tool(160, 52)]), canRefine: false });

  beforeEach(() => {
    vi.mocked(decodeImageToCanvas).mockReset().mockResolvedValue(canvas);
    vi.mocked(traceAll).mockReset().mockResolvedValue(traced);
    vi.mocked(originalOf).mockReset();
    vi.mocked(wakeServer).mockReset();
    // No GPU server: the trace of the device stands.
    vi.mocked(sharpened)
      .mockReset()
      .mockImplementation((_canvas, _image, device) => Promise.resolve({ scene: device }));
  });
  afterEach(() => {
    vi.useRealTimers();
    useServerTrace.setState({ answer: null });
  });

  it('says that the page holds no photo, with no trace', async () => {
    expect(await readPhotoOutlines(null)).toEqual({ photo: null, missing: 'noPhoto' });
    expect(decodeImageToCanvas).not.toHaveBeenCalled();
  });

  it('traces the bytes of the photo as a JPEG', async () => {
    const data = await readPhotoOutlines(photo());

    const [blob] = vi.mocked(decodeImageToCanvas).mock.calls[0];
    expect(blob.type).toBe('image/jpeg');
    expect(await blob.text()).toBe('jpeg bytes');
    expect(vi.mocked(traceAll).mock.calls[0][0]).toBe(canvas);
    expect(data.photo?.tools).toEqual([
      {
        id: 't1',
        longPx: 400,
        shortPx: 100,
        longMm: 160,
        shortMm: 52,
        box: [10, 40, 50, 60],
        holes: 0,
      },
    ]);
  });

  it('traces one photo one time, and each other photo by itself', async () => {
    const first = photo();

    const [once, again] = await Promise.all([readPhotoOutlines(first), readPhotoOutlines(first)]);
    await readPhotoOutlines(first);
    await readPhotoOutlines(photo());

    expect(again).toBe(once);
    expect(traceAll).toHaveBeenCalledTimes(2);
  });

  it('finds no tool when the tracer finds none, and traces again the next time', async () => {
    const sent = photo();
    // The tracer gives the same result when its model did not load, which a later read can mend.
    vi.mocked(traceAll).mockResolvedValueOnce(err('noObject'));

    expect(await readPhotoOutlines(sent)).toEqual({ photo: null, missing: 'noTool' });
    expect((await readPhotoOutlines(sent)).photo?.found).toBe(1);
    expect(traceAll).toHaveBeenCalledTimes(2);
  });

  it('says that the trace failed, and traces again the next time', async () => {
    const sent = photo();
    vi.mocked(decodeImageToCanvas).mockRejectedValueOnce(new Error('no decoder'));

    expect(await readPhotoOutlines(sent)).toEqual({ photo: null, missing: 'failed' });
    expect((await readPhotoOutlines(sent)).photo?.found).toBe(1);
    expect(decodeImageToCanvas).toHaveBeenCalledTimes(2);
  });

  it('names the photo by its key, and keeps each outline for a pocket under that key', async () => {
    const sent = photo();

    const data = await readPhotoOutlines(sent);

    expect(data.photo?.key).toBe(photoKey(sent.data));
    expect(readPhotoOutlinesData.safeParse(data).success).toBe(true);
    expect(photoOutline(`${data.photo?.key}.t1`)).toMatchObject({ units: 'mm', long: 160 });
    expect(photoOutline(`${data.photo?.key}.t2`)).toBeNull();
  });

  it('keeps the outlines of a scale that the read calls wrong as needing the real length', async () => {
    const corners = box(50, 25, 900, 450) as [Point, Point, Point, Point];
    const wide: SceneReference = { kind: 'card', card: { corners, fitness: 0.9 } };
    vi.mocked(traceAll).mockResolvedValueOnce(
      ok({ scene: scene([tool(59.6, 19.6)], wide), canRefine: false })
    );

    const data = await readPhotoOutlines(photo());

    expect(formatReadPhotoOutlines(data)).toContain('That scale is wrong');
    expect(photoOutline(`${data.photo?.key}.t1`)).toMatchObject({ units: 'px', long: 400 });
  });

  it('measures a turned card by its own area, not by the box around it', async () => {
    const corners = [
      { x: 500, y: 10 },
      { x: 950, y: 250 },
      { x: 500, y: 490 },
      { x: 50, y: 250 },
    ] as [Point, Point, Point, Point];
    const turned: SceneReference = { kind: 'card', card: { corners, fitness: 0.9 } };
    vi.mocked(traceAll).mockResolvedValueOnce(
      ok({ scene: scene([tool(160.24, 52.06)], turned), canRefine: false })
    );

    const data = await readPhotoOutlines(photo());

    expect(data.photo?.scale).toMatchObject({ kind: 'card', area: 43.2 });
    expect(formatReadPhotoOutlines(data)).not.toContain('That scale is wrong');
  });

  it('keeps the outlines again at a later read, after newer photos pushed them out', async () => {
    const sent = photo();
    const key = (await readPhotoOutlines(sent)).photo?.key;
    for (const newer of ['a00000', 'b00000', 'c00000', 'd00000']) {
      keepPhotoOutlines(newer, new Map());
    }
    expect(photoOutline(`${key}.t1`)).toBeNull();

    await readPhotoOutlines(sent);

    expect(photoOutline(`${key}.t1`)?.long).toBe(160);
    expect(traceAll).toHaveBeenCalledTimes(1);
  });

  it('keeps nothing for a read that found no tool', async () => {
    vi.mocked(traceAll).mockResolvedValueOnce(err('noObject'));
    const before = photoOutlinesRevision();

    await readPhotoOutlines(photo());

    expect(photoOutlinesRevision()).toBe(before);
  });

  it('names no key when the trace gave no outline that a pocket can take', async () => {
    const line = [
      { x: 0, y: 0 },
      { x: 5, y: 5 },
      { x: 10, y: 10 },
    ];
    const flat: SceneShape = { imagePoints: box(100, 200, 400, 100), outputPoints: line };
    vi.mocked(traceAll).mockResolvedValueOnce(ok({ scene: scene([flat], null), canRefine: false }));
    const before = photoOutlinesRevision();

    const data = await readPhotoOutlines(photo());

    expect(data.photo?.found).toBe(1);
    expect(data.photo).not.toHaveProperty('key');
    expect(photoOutlinesRevision()).toBe(before);
  });

  describe('with a length that the reader gave', () => {
    const two = scene([tool(160, 52), tool(40, 12, box(600, 100, 100, 30))]);

    it('scales each tool by the mm per px of the named outline', async () => {
      vi.mocked(traceAll).mockResolvedValue(ok({ scene: two, canRefine: false }));

      const data = await readPhotoOutlines(photo(), undefined, { tool: 't1', longMm: 200 });

      expect(data.photo?.scale).toEqual({ kind: 'given', tool: 't1', longMm: 200 });
      expect(data.photo?.tools.map(({ id, longMm, shortMm }) => [id, longMm, shortMm])).toEqual([
        ['t1', 200, 50],
        ['t2', 50, 15],
      ]);
      expect(readPhotoOutlinesData.safeParse(data).success).toBe(true);
    });

    it('keeps the straightened outlines of a scale that the given length agrees with', async () => {
      vi.mocked(traceAll).mockResolvedValue(ok({ scene: two, canRefine: false }));

      const data = await readPhotoOutlines(photo(), undefined, { tool: 't1', longMm: 168 });

      expect(data.photo?.scale).toEqual({ kind: 'given', tool: 't1', longMm: 168 });
      // By the pixels, t1 would be 42 mm wide and t2 12.6 mm.
      expect(data.photo?.tools.map(({ longMm, shortMm }) => [longMm, shortMm])).toEqual([
        [168, 54.6],
        [42, 12.6],
      ]);
      const pocket = photoOutline(`${data.photo?.key}.t1`);
      const ys = pocket?.points.map(([, y]) => y) ?? [];
      expect(pocket?.long).toBeCloseTo(168);
      expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(54.6);
    });

    it('takes the longest tool by its real size when the camera made a nearer one look longer', async () => {
      const far = tool(160, 52, box(100, 20, 300, 60));
      const near = tool(120, 30, box(100, 300, 400, 90));
      vi.mocked(traceAll).mockResolvedValue(ok({ scene: scene([near, far]), canRefine: false }));

      const data = await readPhotoOutlines(photo(), undefined, { tool: 'longest', longMm: 162 });

      expect(data.photo?.scale).toEqual({ kind: 'given', tool: 't2', longMm: 162 });
    });

    it('leaves a scale that the read calls wrong out of the given sizes', async () => {
      const corners = box(0, 0, 1000, 400) as [Point, Point, Point, Point];
      const card: SceneReference = { kind: 'card', card: { corners, fitness: 0.95 } };
      vi.mocked(traceAll).mockResolvedValue(
        ok({ scene: scene([tool(160, 52)], card), canRefine: false })
      );

      const data = await readPhotoOutlines(photo(), undefined, { tool: 't1', longMm: 168 });

      expect(data.photo?.tools[0]).toMatchObject({ longMm: 168, shortMm: 42 });
    });

    it('gives an id to each long tool past the list by area, not to the longest alone', async () => {
      const sockets = Array.from({ length: 14 }, (_, i) => tool(30, 30, box(60 * i, 10, 50, 50)));
      const ruler = tool(200, 3, box(50, 300, 800, 12));
      const probe = tool(150, 3, box(50, 400, 600, 10));
      vi.mocked(traceAll).mockResolvedValue(
        ok({ scene: scene([...sockets, ruler, probe], null), canRefine: false })
      );
      const sent = photo();

      const first = await readPhotoOutlines(sent, undefined, { tool: 'longest', longMm: 300 });
      const right = await readPhotoOutlines(sent, undefined, { tool: 't12', longMm: 150 });

      expect(first.photo?.scale).toMatchObject({ tool: 't11' });
      expect(right.photo?.tools.at(-1)).toMatchObject({ id: 't12', longPx: 600, longMm: 150 });
    });

    it('gives each pocket the shape of the scaled sizes, and leaves the outlines of the photo', async () => {
      vi.mocked(traceAll).mockResolvedValue(ok({ scene: two, canRefine: false }));
      const sent = photo();

      const plain = await readPhotoOutlines(sent);
      const data = await readPhotoOutlines(sent, undefined, { tool: 't1', longMm: 200 });

      const key = data.photo?.key;
      expect(key).toMatch(/^[0-9a-f]{6}$/);
      expect(key).not.toBe(plain.photo?.key);
      const given = photoOutline(`${key}.t1`);
      expect(given).toMatchObject({ units: 'mm', long: 200 });
      const ys = given?.points.map(([, y]) => y) ?? [];
      expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(50);
      expect(photoOutline(`${key}.t2`)).toMatchObject({ long: 50 });
      expect(photoOutline(`${plain.photo?.key}.t1`)).toMatchObject({ long: 160 });
    });

    it('scales a photo with no scale of its own', async () => {
      vi.mocked(traceAll).mockResolvedValue(
        ok({ scene: scene([tool(400, 100)], null), canRefine: false })
      );

      const data = await readPhotoOutlines(photo(), undefined, { tool: 't1', longMm: 120 });

      expect(data.photo?.tools[0]).toMatchObject({ longPx: 400, longMm: 120, shortMm: 30 });
    });

    it('keeps the length that the reader gave when the surface measures over the largest pocket', async () => {
      const surface = tool(1000, 500, box(0, 0, 1000, 500));
      const small = tool(40, 12, box(600, 100, 60, 20));
      vi.mocked(traceAll).mockResolvedValue(
        ok({ scene: scene([surface, small], null), canRefine: false })
      );

      const data = await readPhotoOutlines(photo(), undefined, { tool: 't2', longMm: 100 });
      const text = formatReadPhotoOutlines(data);

      expect(data.photo?.tools[1]).toMatchObject({ longMm: 100, shortMm: 33.3 });
      expect(text).not.toContain('That scale is wrong');
      expect(text).toContain('- t2: 100 x 33.3 mm (60 x 20 px).');
      expect(text).toContain('These sizes use the length that the reader gave');
    });

    it('finds the longest tool itself, and names the outline that it scaled by', async () => {
      const [short, long] = [
        tool(40, 12, box(600, 100, 100, 30)),
        tool(160, 52, box(100, 200, 400, 100)),
      ];
      vi.mocked(traceAll).mockResolvedValue(
        ok({ scene: scene([short, long], null), canRefine: false })
      );
      const sent = photo();

      const data = await readPhotoOutlines(sent, undefined, { tool: 'longest', longMm: 200 });

      expect(data.photo?.scale).toEqual({ kind: 'given', tool: 't2', longMm: 200 });
      expect(data.photo?.tools.map(({ longMm }) => longMm)).toEqual([50, 200]);
      expect(readPhotoOutlinesData.safeParse(data).success).toBe(true);
      // The id of the same outline gives the same pocket shapes.
      const named = await readPhotoOutlines(sent, undefined, { tool: 't2', longMm: 200 });
      expect(named).toEqual(data);
    });

    it('keeps a long thin tool that the list by area would leave out', async () => {
      const sockets = Array.from({ length: 14 }, (_, i) => tool(30, 30, box(60 * i, 10, 50, 50)));
      const ruler = tool(200, 3, box(50, 300, 800, 12));
      vi.mocked(traceAll).mockResolvedValue(
        ok({ scene: scene([...sockets, ruler], null), canRefine: false })
      );

      const data = await readPhotoOutlines(photo(), undefined, { tool: 'longest', longMm: 300 });

      expect(data.photo?.found).toBe(15);
      expect(data.photo?.tools).toHaveLength(12);
      expect(data.photo?.scale).toEqual({ kind: 'given', tool: 't12', longMm: 300 });
      expect(photoOutline(`${data.photo?.key}.t12`)?.long).toBeCloseTo(300, 0);
      expect(data.photo?.tools[0].longMm).toBeCloseTo(18.8, 0);
    });

    it('keeps the longest tool past the edge of a surface that has little area', async () => {
      const sockets = Array.from({ length: 13 }, (_, i) => tool(30, 30, box(60 * i, 10, 50, 50)));
      const ruler = tool(200, 3, box(50, 300, 800, 12));
      const edge = tool(1000, 500, box(0, 0, 1000, 500));
      vi.mocked(traceAll).mockResolvedValue(
        ok({ scene: scene([...sockets, ruler, edge], null), canRefine: false })
      );

      const data = await readPhotoOutlines(photo(), undefined, { tool: 'longest', longMm: 300 });

      expect(data.photo?.tools).toHaveLength(12);
      expect(data.photo?.scale).toEqual({ kind: 'given', tool: 't12', longMm: 300 });
      expect(photoOutline(`${data.photo?.key}.t12`)?.long).toBeCloseTo(300, 0);
    });

    it('does not take the surface under the tools for the longest tool', async () => {
      const surface = tool(1000, 500, box(0, 0, 1000, 500));
      const pliers = tool(40, 12, box(600, 100, 200, 60));
      vi.mocked(traceAll).mockResolvedValue(
        ok({ scene: scene([surface, pliers], null), canRefine: false })
      );

      const data = await readPhotoOutlines(photo(), undefined, { tool: 'longest', longMm: 180 });

      expect(data.photo?.scale).toEqual({ kind: 'given', tool: 't2', longMm: 180 });
    });

    it('scales by a thin tool that lies from corner to corner of the photo', async () => {
      const ruler = tool(200, 3, [
        { x: 50, y: 25 },
        { x: 60, y: 20 },
        { x: 950, y: 475 },
        { x: 940, y: 480 },
      ]);
      const socket = tool(30, 30, box(700, 50, 60, 60));
      vi.mocked(traceAll).mockResolvedValue(
        ok({ scene: scene([ruler, socket], null), canRefine: false })
      );

      const data = await readPhotoOutlines(photo(), undefined, { tool: 'longest', longMm: 300 });

      expect(data.photo?.scale).toEqual({ kind: 'given', tool: 't1', longMm: 300 });
    });

    it('finds no tool when only the surface has an outline, since a new read shows the same', async () => {
      const surface = tool(1000, 500, box(0, 0, 1000, 500));
      vi.mocked(traceAll).mockResolvedValue(
        ok({ scene: scene([surface], null), canRefine: false })
      );

      const data = await readPhotoOutlines(photo(), undefined, { tool: 'longest', longMm: 180 });

      expect(data).toEqual({ photo: null, missing: 'noTool' });
    });

    it('fails with its reason for an id that the photo does not hold', async () => {
      const data = await readPhotoOutlines(photo(), undefined, { tool: 't7', longMm: 200 });

      expect(data).toEqual({ photo: null, missing: 'unknownTool' });
    });

    it('keeps no scale, so a later read without it gives the scale of the photo', async () => {
      vi.mocked(traceAll).mockResolvedValue(ok({ scene: two, canRefine: false }));
      const sent = photo();

      await readPhotoOutlines(sent, undefined, { tool: 't2', longMm: 30 });
      const later = await readPhotoOutlines(sent);

      expect(later.photo?.scale?.kind).toBe('paper');
      expect(later.photo?.tools[0]).toMatchObject({ longMm: 160, shortMm: 52 });
      expect(traceAll).toHaveBeenCalledTimes(1);
    });
  });

  describe('with the AI model', () => {
    const sharp = scene([tool(158, 50)]);
    const ticket = { turn: 'turn-1' };

    it('gives the trace the photo as the question sent it, with the ticket of the turn', async () => {
      vi.mocked(sharpened).mockResolvedValue({ scene: sharp, server: 'used', by: 'model' });
      const sent = photo();

      const data = await readPhotoOutlines(sent, undefined, undefined, ticket);

      expect(vi.mocked(sharpened).mock.calls[0][5]).toEqual({ photo: sent.data, ticket });
      expect(data).toMatchObject({ server: 'used', by: 'model' });
    });

    it('gives the trace no question for a read with no ticket', async () => {
      await readPhotoOutlines(photo());
      expect(vi.mocked(sharpened).mock.calls[0][5]).toBeUndefined();
    });

    it('still names the model when the given length finds no tool to scale by', async () => {
      const surface = scene([tool(1000, 500, box(0, 0, 1000, 500))]);
      vi.mocked(sharpened).mockResolvedValue({ scene: surface, server: 'noTool', by: 'model' });

      const data = await readPhotoOutlines(photo(), undefined, { tool: 'longest', longMm: 200 });

      expect(data).toEqual({ photo: null, missing: 'noTool', server: 'noTool', by: 'model' });
    });

    it('asks the model again for the next question, after it gave no trace for this one', async () => {
      vi.mocked(sharpened).mockResolvedValueOnce({
        scene: traced.value.scene,
        server: 'failed',
        by: 'model',
      });
      const sent = photo();
      expect(await readPhotoOutlines(sent, undefined, undefined, ticket)).toMatchObject({
        server: 'failed',
      });
      vi.mocked(sharpened).mockResolvedValueOnce({ scene: sharp, server: 'used', by: 'model' });
      const next = { turn: 'turn-2' };

      const data = await readPhotoOutlines(sent, undefined, undefined, next);

      expect(vi.mocked(sharpened).mock.calls[1][5]).toEqual({ photo: sent.data, ticket: next });
      expect(data).toMatchObject({ server: 'used', by: 'model' });
    });
  });

  describe('with the GPU server', () => {
    const sharp = scene([tool(158, 50), tool(40, 12, box(600, 100, 100, 30))]);

    it('gives the outlines of the server, under a key of their own', async () => {
      vi.mocked(sharpened).mockResolvedValue({ scene: sharp, server: 'used' });
      const sent = photo();

      const data = await readPhotoOutlines(sent);

      expect(vi.mocked(sharpened).mock.calls[0].slice(0, 3)).toEqual([
        canvas,
        undefined,
        traced.value.scene,
      ]);
      expect(data.server).toBe('used');
      expect(data.photo?.tools.map((one) => one.longMm)).toEqual([158, 40]);
      expect(readPhotoOutlinesData.safeParse(data).success).toBe(true);
      // The ids of the device's trace name other outlines, so they must not reach these.
      expect(data.photo?.key).not.toBe(photoKey(sent.data));
      expect(photoOutline(`${data.photo?.key}.t1`)?.long).toBe(158);
      expect(photoOutline(`${data.photo?.key}.t2`)?.long).toBe(40);
    });

    it.each(['failed', 'noTool', 'unasked'] as const)(
      'gives the outlines of the device and says that the server is %s',
      async (server) => {
        vi.mocked(sharpened).mockResolvedValue({ scene: traced.value.scene, server });
        const sent = photo();

        const data = await readPhotoOutlines(sent);

        expect(data.server).toBe(server);
        expect(data.photo?.key).toBe(photoKey(sent.data));
        expect(readPhotoOutlinesData.safeParse(data).success).toBe(true);
      }
    );

    it('wakes the server before the device starts its trace, one time for a photo', async () => {
      vi.mocked(traceAll).mockImplementation(() => {
        expect(wakeServer).toHaveBeenCalledTimes(1);
        return Promise.resolve(traced);
      });
      const sent = photo();

      await readPhotoOutlines(sent);
      await readPhotoOutlines(sent);

      expect(traceAll).toHaveBeenCalledTimes(1);
      expect(wakeServer).toHaveBeenCalledTimes(1);
    });

    it('traces again after Stop cut a trace short, and no later read joins the cut one', async () => {
      const stop = new AbortController();
      // The server stops on the abort, and the trace of the device stands.
      vi.mocked(sharpened).mockImplementationOnce(
        (_canvas, _image, device, _options, gone) =>
          new Promise((resolve) => {
            gone?.addEventListener('abort', () => resolve({ scene: device }));
          })
      );
      vi.mocked(sharpened).mockResolvedValue({ scene: sharp, server: 'used' });
      const sent = photo();

      const cut = readPhotoOutlines(sent, stop.signal);
      await vi.waitFor(() => expect(sharpened).toHaveBeenCalledTimes(1));
      stop.abort();
      const next = readPhotoOutlines(sent);

      expect((await cut).server).toBeUndefined();
      expect((await next).server).toBe('used');
      expect((await readPhotoOutlines(sent)).server).toBe('used');
      expect(sharpened).toHaveBeenCalledTimes(2);
    });

    it('keeps the device trace that Stop cut short, so the next read runs it once', async () => {
      const stop = new AbortController();
      let release: (value: Awaited<ReturnType<typeof traceAll>>) => void = () => undefined;
      vi.mocked(traceAll).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            release = resolve;
          })
      );
      vi.mocked(sharpened).mockResolvedValue({ scene: sharp, server: 'used' });
      const sent = photo();

      const cut = readPhotoOutlines(sent, stop.signal);
      await vi.waitFor(() => expect(traceAll).toHaveBeenCalledTimes(1));
      stop.abort();
      const next = readPhotoOutlines(sent);
      // The next read reaches the device step while the first trace still runs.
      await new Promise((resolve) => setTimeout(resolve, 0));
      release(traced);
      await cut;

      expect((await next).server).toBe('used');
      expect(traceAll).toHaveBeenCalledTimes(1);
    });

    it('joins a device trace that runs on past the time limit of the read that Stop cut', async () => {
      vi.useFakeTimers();
      const stop = new AbortController();
      let release: (value: Awaited<ReturnType<typeof traceAll>>) => void = () => undefined;
      vi.mocked(traceAll).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            release = resolve;
          })
      );
      vi.mocked(sharpened).mockResolvedValue({ scene: sharp, server: 'used' });
      const sent = photo();

      const cut = readPhotoOutlines(sent, stop.signal);
      await vi.waitFor(() => expect(traceAll).toHaveBeenCalledTimes(1));
      stop.abort();
      await vi.advanceTimersByTimeAsync(60_000);
      await cut;
      const next = readPhotoOutlines(sent);
      await vi.advanceTimersByTimeAsync(0);
      release(traced);

      expect((await next).server).toBe('used');
      expect(traceAll).toHaveBeenCalledTimes(1);
    });

    it('lets the server trace a photo that the device could not', async () => {
      vi.mocked(traceAll).mockRejectedValue(new Error('no model'));
      vi.mocked(sharpened).mockResolvedValue({ scene: sharp, server: 'used' });

      const data = await readPhotoOutlines(photo());

      expect(vi.mocked(sharpened).mock.calls[0][2]).toBeNull();
      expect(data.photo?.found).toBe(2);
    });

    it('says which of the two found no tool, and which could not trace', async () => {
      const none = (server: 'noTool' | 'unasked' | 'failed') =>
        vi.mocked(sharpened).mockResolvedValueOnce({ scene: null, server });

      vi.mocked(traceAll).mockResolvedValue(err('noObject'));
      none('unasked');
      expect(await readPhotoOutlines(photo())).toEqual({
        photo: null,
        missing: 'noTool',
        server: 'unasked',
      });
      none('noTool');
      expect(await readPhotoOutlines(photo())).toEqual({
        photo: null,
        missing: 'noTool',
        server: 'noTool',
      });

      vi.mocked(traceAll).mockRejectedValue(new Error('no model'));
      none('failed');
      expect(await readPhotoOutlines(photo())).toEqual({
        photo: null,
        missing: 'failed',
        server: 'failed',
      });
      // The server looked and found no tool, so the photo has none, whatever the device did.
      none('noTool');
      expect(await readPhotoOutlines(photo())).toEqual({
        photo: null,
        missing: 'noTool',
        server: 'noTool',
      });
    });

    it('traces again for a reader who changed the answer for the server', async () => {
      const sent = photo();
      await readPhotoOutlines(sent);
      await readPhotoOutlines(sent);
      expect(traceAll).toHaveBeenCalledTimes(1);

      useServerTrace.setState({ answer: 'allowed' });
      vi.mocked(sharpened).mockResolvedValue({ scene: sharp, server: 'used' });

      expect((await readPhotoOutlines(sent)).server).toBe('used');
      expect((await readPhotoOutlines(sent)).server).toBe('used');
      expect(traceAll).toHaveBeenCalledTimes(2);
    });

    it('traces the file that the reader picked, at its full size', async () => {
      const file = new Blob(['the file as picked'], { type: 'image/heic' });
      vi.mocked(originalOf).mockReturnValue(file);
      const sent = photo();

      await readPhotoOutlines(sent);

      expect(originalOf).toHaveBeenCalledWith(sent);
      expect(vi.mocked(decodeImageToCanvas).mock.calls).toEqual([[file]]);
    });

    it('traces the photo as sent when the browser cannot open the file again', async () => {
      vi.mocked(originalOf).mockReturnValue(new Blob(['gone'], { type: 'image/heic' }));
      vi.mocked(decodeImageToCanvas).mockRejectedValueOnce(new Error('no decoder'));

      const data = await readPhotoOutlines(photo());

      const [, [sentAgain]] = vi.mocked(decodeImageToCanvas).mock.calls;
      expect(await sentAgain.text()).toBe('jpeg bytes');
      expect(data.photo?.found).toBe(1);
    });

    it('gives the server step the signal that the photo left the chat', async () => {
      vi.mocked(sharpened).mockResolvedValue({ scene: sharp, server: 'used' });
      const gone = new AbortController();

      await readPhotoOutlines(photo(), gone.signal);

      expect(vi.mocked(sharpened).mock.calls[0][4]).toBe(gone.signal);
    });

    it('stops the wait for a read that does not end', async () => {
      vi.useFakeTimers();
      vi.mocked(sharpened).mockReturnValue(new Promise(() => undefined));

      const reading = readPhotoOutlines(photo());
      await vi.advanceTimersByTimeAsync(129_000);
      const early = await Promise.race([reading, Promise.resolve('still waits')]);
      await vi.advanceTimersByTimeAsync(1_000);

      expect(early).toBe('still waits');
      expect(await reading).toEqual({ photo: null, missing: 'failed' });
    });
  });

  describe('with a scan that the reader reviewed', () => {
    const reviewed = scene([tool(212, 31), tool(40, 12, box(600, 100, 100, 30))]);

    it('gives the trace of the scan, and runs no tracer for the photo', async () => {
      const sent = photo();
      keepScanTrace(sent, reviewed, FRAME);

      const data = await readPhotoOutlines(sent);

      expect(data.reviewed).toBe(true);
      expect(data.photo?.tools.map((one) => one.longMm)).toEqual([212, 40]);
      expect(data).not.toHaveProperty('server');
      expect(readPhotoOutlinesData.safeParse(data).success).toBe(true);
      expect(decodeImageToCanvas).not.toHaveBeenCalled();
      expect(traceAll).not.toHaveBeenCalled();
      expect(sharpened).not.toHaveBeenCalled();
      expect(wakeServer).not.toHaveBeenCalled();
    });

    it('keeps the outlines of a scan whose largest tool reads under 10 mm as needing the real length', async () => {
      const sent = photo();
      keepScanTrace(sent, scene([tool(8, 2)]), FRAME);

      const data = await readPhotoOutlines(sent);

      expect(formatReadPhotoOutlines(data)).toContain('the largest outline measures under 10 mm');
      expect(photoOutline(`${data.photo?.key}.t1`)).toMatchObject({ units: 'px', long: 400 });
    });

    it('tells whether the photo has a scale now', () => {
      expect(keepScanTrace(photo(), reviewed, FRAME)).toBe(true);
      const unscaled = { ...scene([tool(400, 100)], null), units: 'px' as const };
      expect(keepScanTrace(photo(), unscaled, FRAME)).toBe(false);
      // No tool in a bin is this small, so the scale of the scan is wrong.
      expect(keepScanTrace(photo(), scene([tool(8, 2)]), FRAME)).toBe(false);
      expect(keepScanTrace(photo(), scene([]), FRAME)).toBe(false);
    });

    it('names the outlines of the scan under a key of their own', async () => {
      const sent = photo();
      keepScanTrace(sent, reviewed, FRAME);

      const data = await readPhotoOutlines(sent);

      expect(data.photo?.key).toMatch(/^[0-9a-f]{6}$/);
      expect(data.photo?.key).not.toBe(photoKey(sent.data));
      expect(photoOutline(`${data.photo?.key}.t1`)?.long).toBe(212);
      expect(photoOutline(`${data.photo?.key}.t2`)?.long).toBe(40);
    });

    it('gives each review of one photo its own key, so a card of the first keeps its outlines', async () => {
      const key = async (kept: SceneTrace): Promise<string | undefined> => {
        const sent = photo();
        keepScanTrace(sent, kept, FRAME);
        return (await readPhotoOutlines(sent)).photo?.key;
      };
      const both = await key(reviewed);
      const one = await key(scene([tool(40, 12, box(600, 100, 100, 30))]));

      expect(one).not.toBe(both);
      expect(await key(reviewed)).toBe(both);
      expect(photoOutline(`${both}.t1`)?.long).toBe(212);
      expect(photoOutline(`${one}.t1`)?.long).toBe(40);
      expect(photoOutline(`${one}.t2`)).toBeNull();
    });

    it('keeps the trace of the scan when the reader changes the answer for the server', async () => {
      const sent = photo();
      keepScanTrace(sent, reviewed, FRAME);
      await readPhotoOutlines(sent);

      useServerTrace.setState({ answer: 'allowed' });
      const data = await readPhotoOutlines(sent);

      expect(data.reviewed).toBe(true);
      expect(traceAll).not.toHaveBeenCalled();
    });

    it('leaves a scan with no tool to the tracers', async () => {
      const sent = photo();
      keepScanTrace(sent, scene([]), FRAME);

      const data = await readPhotoOutlines(sent);

      expect(data).not.toHaveProperty('reviewed');
      expect(traceAll).toHaveBeenCalledTimes(1);
    });

    it('keeps the trace for the photo of the scan only', async () => {
      keepScanTrace(photo(), reviewed, FRAME);

      const data = await readPhotoOutlines(photo());

      expect(data).not.toHaveProperty('reviewed');
      expect(data.photo?.tools.map((one) => one.longMm)).toEqual([160]);
    });
  });

  it('stops the wait for a trace that does not end', async () => {
    vi.useFakeTimers();
    vi.mocked(traceAll).mockReturnValue(new Promise(() => undefined));

    const reading = readPhotoOutlines(photo());
    await vi.advanceTimersByTimeAsync(59_000);
    const early = await Promise.race([reading, Promise.resolve('still waits')]);
    await vi.advanceTimersByTimeAsync(1_000);

    expect(early).toBe('still waits');
    expect(await reading).toEqual({ photo: null, missing: 'failed' });
  });
});
