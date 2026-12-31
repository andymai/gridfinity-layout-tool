import { describe, expect, it } from 'vitest';
import { addPhotoOutlinesInput } from '../contract';
import { photoTraceNumbers, runReadPhotoScan } from './photoScan';
import { sketchSvg } from './photoSketch';

const SCAN = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';

/** A bar with round ends, drawn with a point every few pixels and a waver of `noise` px. */
function bar(cx: number, cy: number, length: number, width: number, noise = 0): [number, number][] {
  const r = width / 2;
  const half = length / 2 - r;
  const points: [number, number][] = [];
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    const side = Math.cos(a) >= 0 ? 1 : -1;
    const waver = noise * Math.sin(i * 2.4);
    points.push([cx + side * half + (r + waver) * Math.cos(a), cy + (r + waver) * Math.sin(a)]);
  }
  return points;
}

const input = (more: Record<string, unknown> = {}) =>
  addPhotoOutlinesInput.parse({
    scan: SCAN,
    width: 1200,
    height: 900,
    tools: [{ outline: bar(600, 450, 800, 120) }],
    ...more,
  });

const read = (svg: string) =>
  runReadPhotoScan({ scan: SCAN, photos: [svg], page: null, expiresInSeconds: 600 }).data
    ?.photos[0];

describe('sketchSvg', () => {
  it('gives the sizes in mm by the two marks and the length between them', () => {
    const sketched = sketchSvg(input({ scale: { a: [100, 800], b: [500, 800], lengthMm: 100 } }));
    expect(sketched.ok).toBe(true);
    const photo = read(sketched.ok ? sketched.value : '');
    expect(photo).toMatchObject({ units: 'mm', scale: 'ruler' });
    expect(photo?.tools).toHaveLength(1);
    expect(photo?.tools[0].long).toBeGreaterThan(196);
    expect(photo?.tools[0].long).toBeLessThan(201);
    expect(photo?.tools[0].short).toBeGreaterThan(28);
    expect(photo?.tools[0].short).toBeLessThan(31);
  });

  it('keeps the units of the photo when no scale came', () => {
    const sketched = sketchSvg(input());
    const photo = read(sketched.ok ? sketched.value : '');
    expect(photo).toMatchObject({ units: 'photo', scale: null });
    expect(photo?.tools[0].long).toBeGreaterThan(780);
  });

  it('draws a wavering outline smooth, and stays close to it', () => {
    const sketched = sketchSvg(input({ tools: [{ outline: bar(600, 450, 800, 120, 4) }] }));
    const photo = read(sketched.ok ? sketched.value : '');
    // The sketch as drawn is 128 wide at its widest and 112 at its narrowest.
    expect(photo?.tools[0].short).toBeGreaterThan(114);
    expect(photo?.tools[0].short).toBeLessThan(126);
  });

  it('gives each tool a path of its own, in the order that they came', () => {
    const sketched = sketchSvg(
      input({ tools: [{ outline: bar(600, 200, 800, 120) }, { outline: bar(600, 600, 300, 60) }] })
    );
    const svg = sketched.ok ? sketched.value : '';
    expect(photoTraceNumbers(svg)).toEqual([1, 2]);
    expect(read(svg)?.tools.map((tool) => Math.round(tool.long / 100))).toEqual([8, 3]);
  });

  it('writes numbers and path letters alone, whatever came in', () => {
    const sketched = sketchSvg(input());
    expect(
      sketched.ok && /^<svg [^<>]*>(<path d="[MLZ0-9 .-]+"\/>)+<\/svg>$/.test(sketched.value)
    ).toBe(true);
  });

  it('refuses marks that lie too close to give a scale, and an outline with no area', () => {
    const close = sketchSvg(input({ scale: { a: [100, 100], b: [103, 100], lengthMm: 50 } }));
    expect(close.ok ? '' : close.error).toContain('scale');
    const flat = sketchSvg(
      input({
        tools: [
          {
            outline: [
              [10, 10],
              [400, 10],
              [800, 10],
            ],
          },
        ],
      })
    );
    expect(flat.ok ? '' : flat.error).toContain('tools[0]');
  });
});

describe('sketchSvg on an outline that it must refuse', () => {
  it('refuses an outline that runs back and forth across the photo, before it smooths it', () => {
    const zigzag: [number, number][] = Array.from({ length: 400 }, (_, i) => [
      i % 2 === 0 ? 0 : 8000,
      (i / 400) * 6000,
    ]);
    const started = performance.now();
    const sketched = sketchSvg(
      addPhotoOutlinesInput.parse({
        scan: SCAN,
        width: 8000,
        height: 6000,
        tools: [{ outline: zigzag }],
      })
    );
    expect(sketched.ok ? '' : sketched.error).toContain('tools[0].outline is longer');
    expect(performance.now() - started).toBeLessThan(200);
  });

  it('refuses an outline that crosses itself', () => {
    const bow: [number, number][] = [
      [100, 100],
      [900, 700],
      [900, 100],
      [100, 700],
    ];
    const sketched = sketchSvg(input({ tools: [{ outline: bow }] }));
    expect(sketched.ok ? '' : sketched.error).toContain('crosses itself');
  });

  it('gives every size that the read of a scan can show', () => {
    const wide = sketchSvg(
      addPhotoOutlinesInput.parse({
        scan: SCAN,
        width: 8000,
        height: 6000,
        tools: [{ outline: bar(4000, 3000, 7800, 400) }],
      })
    );
    expect(read(wide.ok ? wide.value : '')?.tools[0].long).toBeGreaterThan(7700);
    expect(
      addPhotoOutlinesInput.safeParse({
        scan: SCAN,
        width: 12_000,
        height: 900,
        tools: [{ outline: bar(600, 450, 800, 120) }],
      }).success
    ).toBe(false);
  });
});

describe('addPhotoOutlinesInput', () => {
  it('takes no point outside the photo, no more tools than a photo holds, and no field of its own', () => {
    const base = { scan: SCAN, width: 1200, height: 900 };
    const outline = bar(600, 450, 800, 120);
    expect(addPhotoOutlinesInput.safeParse({ ...base, tools: [{ outline }] }).success).toBe(true);
    expect(
      addPhotoOutlinesInput.safeParse({ ...base, tools: [{ outline: [...outline, [1300, 5]] }] })
        .success
    ).toBe(false);
    expect(
      addPhotoOutlinesInput.safeParse({ ...base, tools: Array(13).fill({ outline }) }).success
    ).toBe(false);
    expect(addPhotoOutlinesInput.safeParse({ ...base, tools: [] }).success).toBe(false);
    expect(
      addPhotoOutlinesInput.safeParse({ ...base, tools: [{ outline, svg: '<svg/>' }] }).success
    ).toBe(false);
    expect(
      addPhotoOutlinesInput.safeParse({ ...base, tools: [{ outline: outline.slice(0, 2) }] })
        .success
    ).toBe(false);
  });
});
