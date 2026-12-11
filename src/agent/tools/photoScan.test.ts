import { describe, expect, it } from 'vitest';
import { PHOTO_SCAN_LIMITS, SCAN_TRACE_REF } from '@/agent/contract';
import { PHOTO_TRACE_REF } from '@/agent/contract/photoOutlines';
import { alignedOutline } from '@/agent/changes/pocketOutline';
import { svgFromShapes } from '@/shared/scanReview/scanFlow';
import { rulerReference } from '@/shared/scanTrace';
import type { Point, SceneShape } from '@/shared/scanTrace';
import { photoTraceNumbers, runReadPhotoScan, scanTraceIds, scanTraceReader } from './photoScan';
import type { StoredPhotoScan } from './photoScan';

const SCAN = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';

const ring = (x0: number, y0: number, x1: number, y1: number): Point[] => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];
const shape = (points: Point[], holes: Point[][] = []): SceneShape => ({
  imagePoints: points,
  outputPoints: points,
  ...(holes.length === 0
    ? {}
    : { holes: holes.map((hole) => ({ imagePoints: hole, outputPoints: hole })) }),
});

// A wrench laid along x and a screwdriver laid along y, as the page sends them.
const WRENCH = ring(10, 10, 190, 34);
const DRIVER = ring(220, 10, 244, 160);
const TWO_TOOLS = svgFromShapes([shape(WRENCH), shape(DRIVER)], 'mm');

const stored = (photos: string[], extra: Partial<StoredPhotoScan> = {}): StoredPhotoScan => ({
  scan: SCAN,
  photos,
  page: null,
  expiresInSeconds: 1500,
  ...extra,
});

describe('runReadPhotoScan', () => {
  it('names each tool of each photo with a trace and its sides in mm', () => {
    const run = runReadPhotoScan(stored([TWO_TOOLS, TWO_TOOLS]));
    expect(run.isError).toBe(false);
    expect(run.data?.expiresInMinutes).toBe(25);
    expect(run.data?.photos.map((photo) => photo.id)).toEqual(['p1', 'p2']);
    const [wrench, driver] = run.data?.photos[1].tools ?? [];
    expect(wrench).toEqual({ id: 't1', trace: `${SCAN}.p2.t1`, long: 180, short: 24, holes: 0 });
    expect(driver).toMatchObject({ trace: `${SCAN}.p2.t2`, long: 150, short: 24 });
    expect(run.data?.photos[0].units).toBe('mm');
    expect(run.content).toContain(`trace "${SCAN}.p1.t1"`);
    expect(run.content).toContain('ask the person how thick each tool is');
    expect(run.pictures).toHaveLength(2);
    expect(run.pictures[0].svg).toContain('>t2</text>');
  });

  it('gives the sizes of a photo with no scale in its own units, and asks for a length', () => {
    const run = runReadPhotoScan(stored([svgFromShapes([shape(WRENCH)], 'px')]));
    expect(run.data?.photos[0]).toMatchObject({ units: 'photo', scale: null });
    expect(run.content).toContain('shows no scale');
    expect(run.content).toContain('lengthMm');
  });

  it('reads the scale that the page writes', () => {
    const ruler = rulerReference({ x: 0, y: 0 }, { x: 200, y: 0 }, 100);
    const svg = svgFromShapes([shape(WRENCH)], 'mm', false, ruler);
    expect(runReadPhotoScan(stored([svg])).data?.photos[0]).toMatchObject({
      units: 'mm',
      scale: 'ruler',
    });
  });

  it('reads what sized the photo when the page names it', () => {
    const svg = TWO_TOOLS.replace(
      'data-scan-units="mm"',
      'data-scan-units="mm" data-scan-scale="paper"'
    );
    const run = runReadPhotoScan(stored([svg]));
    expect(run.data?.photos[0].scale).toBe('paper');
    expect(run.content).toContain('the sheet of paper under the tools');
    const unknown = TWO_TOOLS.replace('<svg ', '<svg data-scan-scale="moon" ');
    expect(runReadPhotoScan(stored([unknown])).data?.photos[0].scale).toBeNull();
  });

  it('counts the holes that the page kept', () => {
    const svg = svgFromShapes([shape(ring(0, 0, 60, 60), [ring(20, 20, 40, 40)])], 'mm', true);
    expect(runReadPhotoScan(stored([svg])).data?.photos[0].tools[0].holes).toBe(1);
  });

  it('tells the agent to wait while the page sent nothing, with where the page is', () => {
    const run = runReadPhotoScan(stored([], { page: 'review' }));
    expect(run.data?.photos).toEqual([]);
    expect(run.data?.page).toBe('review');
    expect(run.content).toContain('The page sent no photo yet');
    expect(run.content).toContain('shows the review of a new photo');
    expect(run.pictures).toEqual([]);
  });

  it('keeps the first tools and photos up to the limits, and skips a path that is no outline', () => {
    const many = Array.from({ length: PHOTO_SCAN_LIMITS.TOOLS + 3 }, (_, i) =>
      shape(ring(i * 30, 0, i * 30 + 20, 80))
    );
    const svg = svgFromShapes(many, 'mm').replace('<path ', '<path d="M0 0 L1 1 Z"/><path ');
    const photos = Array.from({ length: PHOTO_SCAN_LIMITS.PHOTOS + 2 }, () => svg);
    const run = runReadPhotoScan(stored(photos));
    expect(run.data?.photos).toHaveLength(PHOTO_SCAN_LIMITS.PHOTOS);
    expect(run.data?.photos[0].tools).toHaveLength(PHOTO_SCAN_LIMITS.TOOLS);
    expect(run.data?.photos[0].tools[0].long).toBe(80);
  });
});

describe('photoTraceNumbers', () => {
  it('numbers each path of a photo as read_photo_scan numbers its traces', () => {
    const svg = svgFromShapes([shape(WRENCH), shape(ring(5, 5, 5, 5)), shape(DRIVER)], 'mm');
    expect(photoTraceNumbers(svg)).toEqual([1, null, 2]);
    const read = runReadPhotoScan(stored([svg])).data?.photos[0].tools;
    expect(read?.map((tool) => [tool.id, tool.long])).toEqual([
      ['t1', 180],
      ['t2', 150],
    ]);
  });

  it('gives no number past the most tools that a photo holds', () => {
    const many = Array.from({ length: PHOTO_SCAN_LIMITS.TOOLS + 2 }, (_, i) =>
      shape(ring(i * 30, 0, i * 30 + 20, 80))
    );
    const numbers = photoTraceNumbers(svgFromShapes(many, 'mm'));
    expect(numbers).toHaveLength(PHOTO_SCAN_LIMITS.TOOLS + 2);
    expect(numbers.at(PHOTO_SCAN_LIMITS.TOOLS - 1)).toBe(PHOTO_SCAN_LIMITS.TOOLS);
    expect(numbers.slice(PHOTO_SCAN_LIMITS.TOOLS)).toEqual([null, null]);
  });
});

describe('scanTraceReader', () => {
  const read = scanTraceReader(new Map([[SCAN, [TWO_TOOLS]]]));

  it('gives the outline of a trace as a pocket takes it, turned along x', () => {
    const outline = read(`${SCAN}.p1.t2`);
    expect(outline).toEqual(alignedOutline(DRIVER, 'mm'));
    expect(outline?.long).toBe(150);
  });

  it('gives null for a scan, a photo or a tool that it does not hold', () => {
    for (const trace of [
      `${SCAN}.p2.t1`,
      `${SCAN}.p1.t3`,
      `${SCAN}.p0.t1`,
      `${SCAN}.p1.t0`,
      '9b2f4c1e-0d3a-4e5f-8a6b-7c8d9e0f1a2b.p1.t1',
      'abc123.t1',
    ]) {
      expect(read(trace), trace).toBeNull();
    }
  });

  it('reads a hostile photo in one pass, and skips an outline with too many points', () => {
    const open = `<svg data-scan-units="mm">${'<path d="M0 0'.repeat(40_000)}</svg>`;
    const unclosed = `<svg data-scan-units="mm">${'<path'.repeat(100_000)}></svg>`;
    const dense = `M${Array.from({ length: 12_000 }, (_, i) => `${Math.cos(i) * 50} ${Math.sin(i) * 50}`).join(' L')} Z`;
    const huge = `<svg data-scan-units="mm"><path d="${dense}"/></svg>`;
    const hostile = scanTraceReader(new Map([[SCAN, [open, unclosed, huge]]]));
    for (const photo of [1, 2, 3]) expect(hostile(`${SCAN}.p${photo}.t1`)).toBeNull();
  });
});

describe('scan trace refs', () => {
  it('match the trace of a pocket, as Ask AI refs still do', () => {
    expect(PHOTO_TRACE_REF.test(`${SCAN}.p1.t2`)).toBe(true);
    expect(PHOTO_TRACE_REF.test('abc123.t1')).toBe(true);
    expect(PHOTO_TRACE_REF.test(`${SCAN}.t2`)).toBe(false);
    expect(SCAN_TRACE_REF.test('abc123.t1')).toBe(false);
  });

  it('collect each scan id of the new pockets once', () => {
    const other = '9b2f4c1e-0d3a-4e5f-8a6b-7c8d9e0f1a2b';
    const ids = scanTraceIds([
      { value: { shape: 'path', trace: `${SCAN}.p1.t1` } },
      { value: { shape: 'path', trace: `${SCAN}.p2.t1` } },
      { value: { shape: 'path', trace: `${other}.p1.t1` } },
      { value: { shape: 'path', trace: 'abc123.t1' } },
      { value: null },
      { value: 12 },
    ]);
    expect(ids).toEqual([SCAN, other]);
  });
});
