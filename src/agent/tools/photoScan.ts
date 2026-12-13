import { SVGPathData } from 'svg-pathdata';
import { PHOTO_SCALES, PHOTO_SCAN_LIMITS, SCAN_TRACE_REF, readPhotoScanData } from '../contract';
import type { PageStep, PhotoScale, ReadPhotoScanData, ScanPhoto } from '../contract';
import type { ToolOutput } from '../contract/tool';
import { alignedOutline } from '../changes/pocketOutline';
import type { TracedOutline } from '../changes/pocketOutline';
import type { Point } from '@/shared/scanTrace/types';

/** A scan as the server keeps it: the SVG that the page sent for each photo, oldest first. */
export interface StoredPhotoScan {
  readonly scan: string;
  readonly photos: readonly string[];
  readonly page: PageStep | null;
  readonly expiresInSeconds: number;
}

export interface PictureSvg {
  readonly svg: string;
  readonly width: number;
}

export interface ReadPhotoScanOutput extends ToolOutput<ReadPhotoScanData> {
  readonly pictures: readonly PictureSvg[];
}

interface SheetTool {
  readonly outline: TracedOutline;
  readonly short: number;
  readonly rings: readonly (readonly Point[])[];
}

interface Sheet {
  readonly units: 'mm' | 'px';
  readonly scale: PhotoScale['kind'] | null;
  readonly tools: readonly SheetTool[];
  /** One for each path read, in order: the number of its trace, or null for a path that is none. */
  readonly numbers: readonly (number | null)[];
}

// What one photo may cost to read. The page sends a few hundred points for each tool.
const PATHS_READ = 64;
const RING_POINTS = 10_000;

// Each pattern runs on the text of one tag, and none can rescan it.
const D = /\sd="([^"]*)"/;
const MM = /\sdata-scan-units="mm"/;
const SCALE = /\sdata-scan-scale="([a-z]+)"/;

/**
 * The attribute text of the first `most` tags named `name`, in one pass from
 * left to right: the SVG comes from anyone with the link of the scan.
 */
function tagsOf(svg: string, name: string, most: number): string[] {
  const open = `<${name}`;
  const tags: string[] = [];
  let at = svg.indexOf(open);
  while (at !== -1 && tags.length < most) {
    const end = svg.indexOf('>', at);
    if (end === -1) break;
    if (/[\s/>]/.test(svg.charAt(at + open.length))) tags.push(svg.slice(at + open.length, end));
    at = svg.indexOf(open, end + 1);
  }
  return tags;
}

const isScale = (value: string | undefined): value is PhotoScale['kind'] =>
  (PHOTO_SCALES as readonly string[]).includes(value ?? '');

function ringsOf(d: string): Point[][] {
  let commands: SVGPathData['commands'];
  try {
    commands = new SVGPathData(d).toAbs().normalizeHVZ(false).commands;
  } catch {
    return [];
  }
  const rings: Point[][] = [];
  for (const command of commands) {
    if (command.type === SVGPathData.MOVE_TO) rings.push([{ x: command.x, y: command.y }]);
    // normalizeHVZ turned each H and V into an L, so every step that draws has both ends.
    else if ('x' in command && 'y' in command && rings.length > 0) {
      rings[rings.length - 1].push({ x: command.x, y: command.y });
    }
  }
  return rings.filter((ring) => ring.length >= 3);
}

/** The tools of one photo of a scan: the first ring of each path is its outline, the others its holes. */
function sheetOf(svg: string): Sheet {
  const [root = ''] = tagsOf(svg, 'svg', 1);
  const units = MM.test(root) ? 'mm' : 'px';
  const scale = SCALE.exec(root)?.[1];
  const tools: SheetTool[] = [];
  const numbers: (number | null)[] = [];
  for (const tag of tagsOf(svg, 'path', PATHS_READ)) {
    const tool = tools.length < PHOTO_SCAN_LIMITS.TOOLS ? sheetToolOf(tag, units) : null;
    if (tool !== null) tools.push(tool);
    numbers.push(tool === null ? null : tools.length);
  }
  return { units, scale: units === 'mm' && isScale(scale) ? scale : null, tools, numbers };
}

function sheetToolOf(tag: string, units: 'mm' | 'px'): SheetTool | null {
  const rings = ringsOf(D.exec(tag)?.[1] ?? '');
  if (rings.length === 0 || rings[0].length > RING_POINTS) return null;
  const outline = alignedOutline(rings[0], units);
  if (outline === null) return null;
  const short = Math.max(...outline.points.map(([, y]) => y));
  return { outline, short, rings };
}

/**
 * The number that read_photo_scan gives the trace of each path of a photo, in
 * the order of its paths: null for a path that is no trace. A path past the
 * last one read has no entry.
 */
export function photoTraceNumbers(svg: string): (number | null)[] {
  return [...sheetOf(svg).numbers];
}

/** Reads the outline of each scan trace from the photos of its scan, and parses each photo once. */
export function scanTraceReader(
  photos: ReadonlyMap<string, readonly string[]>
): (trace: string) => TracedOutline | null {
  const sheets = new Map<string, Sheet>();
  return (trace) => {
    const match = SCAN_TRACE_REF.exec(trace);
    if (match === null) return null;
    const [, scan, photo, tool] = match;
    const index = Number(photo) - 1;
    const svg = index >= 0 ? photos.get(scan)?.at(index) : undefined;
    if (svg === undefined) return null;
    const key = `${scan}.${index}`;
    const sheet = sheets.get(key) ?? sheetOf(svg);
    sheets.set(key, sheet);
    return sheet.tools[Number(tool) - 1]?.outline ?? null;
  };
}

/** The scan ids that the new pockets of `changes` take a trace from. */
export function scanTraceIds(changes: readonly { readonly value: unknown }[]): string[] {
  const ids = new Set<string>();
  for (const { value } of changes) {
    const trace = (value as { trace?: unknown } | null)?.trace;
    const match = typeof trace === 'string' ? SCAN_TRACE_REF.exec(trace) : null;
    if (match !== null) ids.add(match[1]);
  }
  return [...ids];
}

const tenth = (value: number): number => Math.round(value * 10) / 10;
const sized = (value: number): number => Math.min(PHOTO_SCAN_LIMITS.SIZE, tenth(value));

// Label and line sizes as a part of the larger side of the photo's outlines.
const LABEL = 0.045;
const LINE = 0.004;

function pictureOf(id: string, sheet: Sheet): PictureSvg | null {
  const points = sheet.tools.flatMap((tool) => tool.rings[0]);
  if (points.length === 0) return null;
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const [left, top] = [Math.min(...xs), Math.min(...ys)];
  const side = Math.max(Math.max(...xs) - left, Math.max(...ys) - top, 1);
  const label = side * LABEL;
  const pad = label * 2;
  const d = (ring: readonly Point[]): string =>
    `M${ring.map((point) => `${tenth(point.x)} ${tenth(point.y)}`).join(' L')} Z`;
  const shapes = sheet.tools.map((tool, index) => {
    const ring = tool.rings[0];
    const cx = (Math.min(...ring.map((p) => p.x)) + Math.max(...ring.map((p) => p.x))) / 2;
    const cy = (Math.min(...ring.map((p) => p.y)) + Math.max(...ring.map((p) => p.y))) / 2;
    return (
      `<path d="${tool.rings.map(d).join(' ')}" fill="#dbeafe" fill-rule="evenodd" stroke="#1e3a8a" stroke-width="${tenth(side * LINE) || 0.1}"/>` +
      `<text x="${tenth(cx)}" y="${tenth(cy + label * 0.35)}" fill="#111827" stroke="#ffffff" stroke-width="${tenth(label * 0.15)}" paint-order="stroke">t${index + 1}</text>`
    );
  });
  const width = Math.max(...xs) - left + pad * 2;
  const height = Math.max(...ys) - top + pad * 2 + label * 1.5;
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${tenth(left - pad)} ${tenth(top - pad - label * 1.5)} ${tenth(width)} ${tenth(height)}" font-size="${tenth(label)}" text-anchor="middle">`,
    `<text x="${tenth(left - pad + width / 2)}" y="${tenth(top - pad)}" fill="#4b5563">${id}</text>`,
    ...shapes,
    '</svg>',
  ].join('');
  // The rasterizer draws 4 px for each unit, up to 1000 px, so every picture gets the full width.
  return { svg, width: 250 };
}

const SCALE_TEXT: Record<PhotoScale['kind'], string> = {
  paper: 'the sheet of paper under the tools',
  card: 'a bank card beside the tools',
  sheet: 'the calibration sheet',
  baseplate: 'the baseplate grid',
  strip: 'the measuring strip',
  ruler: 'a length that the person marked',
  given: 'a length that the person gave for one tool',
};

const PAGE_TEXT: Record<PageStep, string> = {
  opened: 'The page is open, and no new photo is in it yet.',
  photo: 'The page has a new photo that it traces now.',
  review: 'The page shows the review of a new photo, which the person did not send yet.',
};

const refused = (content: string): ReadPhotoScanOutput => ({
  isError: true,
  content,
  pictures: [],
});

function photoLine(photo: ScanPhoto): string {
  const head =
    photo.units === 'mm'
      ? `Photo ${photo.id}, in mm${photo.scale === null ? '' : ` from ${SCALE_TEXT[photo.scale]}`}:`
      : `Photo ${photo.id} shows no scale, so its sizes are in units of the photo:`;
  const unit = photo.units === 'mm' ? ' mm' : '';
  const tools = photo.tools.map(
    (tool) =>
      `- ${tool.id}: ${tool.long} x ${tool.short}${unit}, trace "${tool.trace}".${tool.holes > 0 ? ` ${tool.holes} ${tool.holes === 1 ? 'hole' : 'holes'}.` : ''}`
  );
  return [head, ...(tools.length > 0 ? tools : ['- No outline that a pocket can take.'])].join(
    '\n'
  );
}

const POCKET_TEXT =
  'To cut a pocket that holds a tool, give design_bin a new pocket of shape path with x, y and its trace. The pocket takes the outer outline, turned so that its long side lies along x. It starts with the fit that the editor gives a scanned outline: a small clearance around the tool and an entry chamfer. Give clearance or chamferWidth only when the person wants another fit. A photo shows no thickness, so ask the person how thick each tool is, and set cutDepth from that. Give lengthMm, the real length of the long side in mm, when the person measured the tool, and for each trace of a photo with no scale.';

export function runReadPhotoScan(stored: StoredPhotoScan): ReadPhotoScanOutput {
  const sheets = stored.photos.slice(0, PHOTO_SCAN_LIMITS.PHOTOS).map(sheetOf);
  const minutes = Math.max(0, Math.ceil(stored.expiresInSeconds / 60));
  const data = readPhotoScanData.safeParse({
    scan: stored.scan,
    expiresInMinutes: minutes,
    page: stored.page,
    photos: sheets.map((sheet, index) => ({
      id: `p${index + 1}`,
      units: sheet.units === 'mm' ? 'mm' : 'photo',
      scale: sheet.scale,
      tools: sheet.tools.map((tool, at) => ({
        id: `t${at + 1}`,
        trace: `${stored.scan}.p${index + 1}.t${at + 1}`,
        long: sized(tool.outline.long),
        short: sized(tool.short),
        holes: tool.rings.length - 1,
      })),
    })),
  });
  if (!data.success) return refused('The scan holds no outlines that this tool reads.');
  const { photos } = data.data;
  const count = `${photos.length} ${photos.length === 1 ? 'photo' : 'photos'}`;
  const lines = [
    `Photo scan ${stored.scan}: ${count}, ${minutes} ${minutes === 1 ? 'minute' : 'minutes'} left.`,
    ...(stored.page === null ? [] : [PAGE_TEXT[stored.page]]),
    ...(photos.length === 0
      ? [
          'The page sent no photo yet. Ask the person to take the photos on the page, review the outlines and send them, then call read_photo_scan again.',
        ]
      : [
          'The person kept these outlines in the review on the page. The pictures show them with their ids: match each id to a tool by its shape, and ask the person when you are not sure.',
          ...photos.map(photoLine),
          POCKET_TEXT,
          'The sizes come from one photo, and a thick tool reads a little larger than it is, so tell the person to check them against the real tool before a print.',
        ]),
  ];
  return {
    isError: false,
    content: lines.join('\n'),
    data: data.data,
    pictures: sheets.flatMap((sheet, index) => pictureOf(`p${index + 1}`, sheet) ?? []),
  };
}
