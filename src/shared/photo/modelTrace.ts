/** Outlines are on a grid of this many units along each side of the photo, from its top left. */
export const TRACE_GRID = 1000;
export const TRACE_MAX_TOOLS = 12;
export const TRACE_MAX_POINTS = 160;
export const TRACE_MAX_HOLES = 4;
export const TRACE_NAME_MAX = 40;
/** In grid units squared. Under it, an outline is a speck or a line. */
const MIN_AREA = 100;
/** In grid units. Two marks closer than this cannot size a photo. */
const MIN_SCALE_SPAN = 20;
const MIN_SCALE_MM = 5;
const MAX_SCALE_MM = 5000;

export type TracePoint = readonly [x: number, y: number];

export interface TracedTool {
  /** The model's name for the tool, or empty. */
  readonly name: string;
  readonly outline: readonly TracePoint[];
  readonly holes: readonly (readonly TracePoint[])[];
}

/** Two marks of a tape or a ruler in the photo, and the length between them. */
export interface TracedScale {
  readonly a: TracePoint;
  readonly b: TracePoint;
  readonly lengthMm: number;
}

export interface ModelTrace {
  readonly tools: readonly TracedTool[];
  readonly scale: TracedScale | null;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const onGrid = (value: number): number =>
  Math.round(Math.min(TRACE_GRID, Math.max(0, value)) * 10) / 10;

function readPoint(raw: unknown): TracePoint | null {
  if (!Array.isArray(raw) || raw.length !== 2) return null;
  const x: unknown = raw[0];
  const y: unknown = raw[1];
  if (typeof x !== 'number' || typeof y !== 'number') return null;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return [onGrid(x), onGrid(y)];
}

const same = (a: TracePoint, b: TracePoint): boolean => a[0] === b[0] && a[1] === b[1];

function area(ring: readonly TracePoint[]): number {
  let twice = 0;
  for (let index = 0; index < ring.length; index++) {
    const [x1, y1] = ring[index];
    const [x2, y2] = ring[(index + 1) % ring.length];
    twice += x1 * y2 - x2 * y1;
  }
  return Math.abs(twice) / 2;
}

/** A ring with an area, of at most TRACE_MAX_POINTS points. One bad point refuses the ring. */
function readRing(raw: unknown): TracePoint[] | null {
  if (!Array.isArray(raw)) return null;
  // The stride bounds the work on a list of any length.
  const stride = Math.max(1, Math.ceil(raw.length / TRACE_MAX_POINTS));
  const ring: TracePoint[] = [];
  for (let index = 0; index < raw.length; index += stride) {
    const point = readPoint(raw[index]);
    if (point === null) return null;
    const last = ring.at(-1);
    if (last === undefined || !same(last, point)) ring.push(point);
  }
  const last = ring.at(-1);
  if (ring.length > 1 && last !== undefined && same(ring[0], last)) ring.pop();
  return ring.length >= 3 && area(ring) >= MIN_AREA ? ring : null;
}

// oxlint-disable-next-line no-control-regex -- a name is one line of plain text
const UNPRINTED = /[\x00-\x1F\x7F\u202A-\u202E\u2066-\u2069]/g;

function readName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const line = raw
    .slice(0, TRACE_NAME_MAX * 4)
    .replace(UNPRINTED, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  // A cut between the two halves of a surrogate pair would leave half a character.
  return line.slice(0, TRACE_NAME_MAX).replace(/[\uD800-\uDBFF]$/, '');
}

function readTool(raw: unknown): TracedTool | null {
  if (!isRecord(raw)) return null;
  const outline = readRing(raw.outline);
  if (outline === null) return null;
  const holes = Array.isArray(raw.holes)
    ? raw.holes
        .slice(0, TRACE_MAX_HOLES)
        .map(readRing)
        .filter((ring) => ring !== null)
    : [];
  return { name: readName(raw.name), outline, holes };
}

function readScale(raw: unknown): TracedScale | null {
  if (!isRecord(raw)) return null;
  const a = readPoint(raw.a);
  const b = readPoint(raw.b);
  const { lengthMm } = raw;
  if (a === null || b === null || typeof lengthMm !== 'number') return null;
  if (!(lengthMm >= MIN_SCALE_MM && lengthMm <= MAX_SCALE_MM)) return null;
  if (Math.hypot(a[0] - b[0], a[1] - b[1]) < MIN_SCALE_SPAN) return null;
  return { a, b, lengthMm };
}

/**
 * The trace in what a model or the server sent, with every number and list
 * held to its bound. A bad tool is left out. Null: it is no trace at all.
 */
export function readModelTrace(raw: unknown): ModelTrace | null {
  if (!isRecord(raw) || !Array.isArray(raw.tools)) return null;
  const tools: TracedTool[] = [];
  // The model can send any number of entries, so the loop stops at the cap, not at the end.
  for (const entry of raw.tools.slice(0, TRACE_MAX_TOOLS * 4)) {
    const tool = readTool(entry);
    if (tool !== null) tools.push(tool);
    if (tools.length === TRACE_MAX_TOOLS) break;
  }
  return { tools, scale: readScale(raw.scale) };
}
