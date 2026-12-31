export type Vec = [number, number];
export type Cubic = [Vec, Vec, Vec, Vec];

interface Fit {
  readonly cubic: Cubic;
  readonly error: number;
  readonly worst: number;
}

interface Run {
  readonly from: number;
  readonly to: number;
  readonly left: Vec;
  readonly right: Vec;
}

const MAX_ITERATIONS = 20;
const LENGTH_PARTS = 10;

const unit = (x: number, y: number): Vec => {
  const length = Math.hypot(x, y);
  return [x / length, y / length];
};

const offset = (p: Vec, direction: Vec, by: number): Vec => [
  p[0] + direction[0] * by,
  p[1] + direction[1] * by,
];

function chordLengths(points: readonly Vec[], { from, to }: Run, out: Float64Array): void {
  out[from] = 0;
  for (let i = from + 1; i <= to; i++) {
    out[i] =
      out[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  }
  const total = out[to];
  for (let i = from; i <= to; i++) out[i] /= total;
}

function leastSquares(points: readonly Vec[], run: Run, params: Float64Array): Cubic {
  const { from, to, left, right } = run;
  const first = points[from];
  const last = points[to];
  const [lx, ly] = left;
  const [rx, ry] = right;
  let c00 = 0;
  let c01 = 0;
  let c11 = 0;
  let x0 = 0;
  let x1 = 0;
  for (let i = from; i <= to; i++) {
    const t = params[i];
    const s = 1 - t;
    const nearLeft = 3 * t * (s * s);
    const nearRight = 3 * s * (t * t);
    const ax = lx * nearLeft;
    const ay = ly * nearLeft;
    const bx = rx * nearRight;
    const by = ry * nearRight;
    c00 += ax * ax + ay * ay;
    c01 += ax * bx + ay * by;
    c11 += bx * bx + by * by;
    const w0 = s * s * s;
    const w1 = 3 * s * s * t;
    const w2 = 3 * s * t * t;
    const w3 = t * t * t;
    const dx = points[i][0] - (first[0] * w0 + first[0] * w1 + (last[0] * w2 + last[0] * w3));
    const dy = points[i][1] - (first[1] * w0 + first[1] * w1 + (last[1] * w2 + last[1] * w3));
    x0 += ax * dx + ay * dy;
    x1 += bx * dx + by * dy;
  }
  const determinant = c00 * c11 - c01 * c01;
  const alphaLeft = determinant === 0 ? 0 : (x0 * c11 - x1 * c01) / determinant;
  const alphaRight = determinant === 0 ? 0 : (c00 * x1 - c01 * x0) / determinant;
  const chord = Math.hypot(first[0] - last[0], first[1] - last[1]);
  const least = 1e-6 * chord;
  const usable = !(alphaLeft < least || alphaRight < least);
  return [
    first,
    offset(first, left, usable ? alphaLeft : chord / 3),
    offset(last, right, usable ? alphaRight : chord / 3),
    last,
  ];
}

function lengthShares([p0, p1, p2, p3]: Cubic): Float64Array {
  const shares = new Float64Array(LENGTH_PARTS + 1);
  let [px, py] = p0;
  let sum = 0;
  for (let i = 1; i <= LENGTH_PARTS; i++) {
    const t = i / LENGTH_PARTS;
    const s = 1 - t;
    const w0 = s * s * s;
    const w1 = 3 * s * s * t;
    const w2 = 3 * s * t * t;
    const w3 = t * t * t;
    const x = p0[0] * w0 + p1[0] * w1 + (p2[0] * w2 + p3[0] * w3);
    const y = p0[1] * w0 + p1[1] * w1 + (p2[1] * w2 + p3[1] * w3);
    sum += Math.hypot(x - px, y - py);
    shares[i] = sum;
    px = x;
    py = y;
  }
  for (let i = 0; i <= LENGTH_PARTS; i++) shares[i] /= sum;
  return shares;
}

function paramAtShare(share: number, shares: Float64Array): number {
  for (let i = 1; i <= LENGTH_PARTS; i++) {
    if (share <= shares[i]) {
      const low = (i - 1) / LENGTH_PARTS;
      const high = i / LENGTH_PARTS;
      return ((share - shares[i - 1]) / (shares[i] - shares[i - 1])) * (high - low) + low;
    }
  }
  return NaN;
}

function fitRun(points: readonly Vec[], run: Run, chords: Float64Array, params: Float64Array): Fit {
  const cubic = leastSquares(points, run, params);
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = cubic;
  const shares = lengthShares(cubic);
  let error = 0;
  let worst = run.from + ((run.to - run.from + 1) >> 1);
  for (let i = run.from; i <= run.to; i++) {
    const t = paramAtShare(chords[i], shares);
    const s = 1 - t;
    const w0 = s * s * s;
    const w1 = 3 * s * s * t;
    const w2 = 3 * s * t * t;
    const w3 = t * t * t;
    const dx = x0 * w0 + x1 * w1 + (x2 * w2 + x3 * w3) - points[i][0];
    const dy = y0 * w0 + y1 * w1 + (y2 * w2 + y3 * w3) - points[i][1];
    const distance = dx * dx + dy * dy;
    if (distance > error) {
      error = distance;
      worst = i;
    }
  }
  return { cubic, error, worst };
}

function newtonStep(
  points: readonly Vec[],
  { from, to }: Run,
  [[x0, y0], [x1, y1], [x2, y2], [x3, y3]]: Cubic,
  params: Float64Array
): void {
  for (let i = from; i <= to; i++) {
    const t = params[i];
    const s = 1 - t;
    const w0 = s * s * s;
    const w1 = 3 * s * s * t;
    const w2 = 3 * s * t * t;
    const w3 = t * t * t;
    const dx = x0 * w0 + x1 * w1 + (x2 * w2 + x3 * w3) - points[i][0];
    const dy = y0 * w0 + y1 * w1 + (y2 * w2 + y3 * w3) - points[i][1];
    const v0 = 3 * s * s;
    const v1 = 6 * s * t;
    const v2 = 3 * t * t;
    const vx = (x1 - x0) * v0 + (x2 - x1) * v1 + (x3 - x2) * v2;
    const vy = (y1 - y0) * v0 + (y2 - y1) * v1 + (y3 - y2) * v2;
    const ax = (x2 - x1 * 2 + x0) * (6 * s) + (x3 - x2 * 2 + x1) * (6 * t);
    const ay = (y2 - y1 * 2 + y0) * (6 * s) + (y3 - y2 * 2 + y1) * (6 * t);
    const slope = vx * vx + vy * vy + 2 * (dx * ax + dy * ay);
    if (slope !== 0) params[i] = t - (dx * vx + dy * vy) / slope;
  }
}

function bestFit(
  points: readonly Vec[],
  run: Run,
  maxError: number,
  chords: Float64Array,
  params: Float64Array
): Fit {
  chordLengths(points, run, chords);
  let fit = fitRun(points, run, chords, chords);
  if (fit.error < maxError || fit.error >= maxError * maxError) return fit;
  for (let i = run.from; i <= run.to; i++) params[i] = chords[i];
  for (let round = 0; round < MAX_ITERATIONS; round++) {
    const before = fit;
    newtonStep(points, run, before.cubic, params);
    fit = fitRun(points, run, chords, params);
    if (fit.error < maxError) break;
    const change = fit.error / before.error;
    if (fit.worst === before.worst && change > 0.9999 && change < 1.0001) break;
  }
  return fit;
}

function tangentAt(points: readonly Vec[], at: number): Vec {
  const [bx, by] = points[at - 1];
  const x = bx - points[at + 1][0];
  const y = by - points[at + 1][1];
  if (x !== 0 || y !== 0) return unit(x, y);
  return unit(-(by - points[at][1]), bx - points[at][0]);
}

export function fitCubics(points: readonly Vec[], maxError: number): Cubic[] {
  const end = points.length - 1;
  const chords = new Float64Array(points.length);
  const params = new Float64Array(points.length);
  const cubics: Cubic[] = [];
  const runs: Run[] = [
    {
      from: 0,
      to: end,
      left: unit(points[1][0] - points[0][0], points[1][1] - points[0][1]),
      right: unit(points[end - 1][0] - points[end][0], points[end - 1][1] - points[end][1]),
    },
  ];
  for (let run = runs.pop(); run !== undefined; run = runs.pop()) {
    const { from, to, left, right } = run;
    if (to - from === 1) {
      const [a, b] = [points[from], points[to]];
      const third = Math.hypot(a[0] - b[0], a[1] - b[1]) / 3;
      cubics.push([a, offset(a, left, third), offset(b, right, third), b]);
      continue;
    }
    const { cubic, error, worst } = bestFit(points, run, maxError, chords, params);
    if (error === 0 || error < maxError) {
      cubics.push(cubic);
      continue;
    }
    const toCentre = tangentAt(points, worst);
    const fromCentre: Vec = [-toCentre[0], -toCentre[1]];
    runs.push({ from: worst, to, left: fromCentre, right });
    runs.push({ from, to: worst, left, right: toCentre });
  }
  return cubics;
}
