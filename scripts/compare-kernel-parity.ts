/**
 * Compare the geometry of two test runs, row by row.
 *
 * Default: one kernel against another, from two kernelParityMatrix runs.
 *
 *   tsx scripts/compare-kernel-parity.ts /tmp/parity_occt.json /tmp/parity_brepkit.json
 *
 * Geometry parity is judged on invariants that must agree regardless of
 * tessellation: volume (0.5%, above faceting noise), bounding box (0.05mm),
 * and both meshes being closed. Manifoldness and triangle count are reported
 * per kernel rather than compared, since neither has to match to be correct.
 *
 * `--strict`: a branch against main on ONE kernel, from geometrySnapshot runs
 * (its header has the commands). Each side can be several shard files.
 *
 *   tsx scripts/compare-kernel-parity.ts --strict main-*.json --against branch-*.json
 *
 * Volume may differ by 1e-6 (relative) and a bound by 1e-4 mm. Every other
 * column has to be equal, and both sides need the same rows. Time is only
 * reported. The hashes and the triangle counts repeat on one machine with one
 * lockfile, not between CPUs, so make both sides on the same machine.
 */
import { readFileSync } from 'node:fs';

export interface ParityRow {
  readonly name: string;
  readonly ok: boolean;
  readonly error?: string;
  readonly ms?: number;
  readonly triangles?: number;
  readonly volume?: number;
  readonly boundaryEdges?: number;
  readonly nonManifoldEdges?: number;
  readonly bbox?: readonly number[];
  /** Strict mode compares any other column that a producer writes. */
  readonly [column: string]: unknown;
}

export interface ParityFile {
  readonly kernel: string;
  /** `2/4` when the run built one part of the rows. */
  readonly shard?: string;
  /** What `git describe --always --dirty` gave when the run started. */
  readonly commit?: string;
  readonly rows: readonly ParityRow[];
}

export interface Comparison {
  /** The report, with its verdict as the last part. */
  readonly lines: readonly string[];
  readonly problems: readonly string[];
}

const VOLUME_TOL = 0.005;
const BBOX_TOL = 0.05;
const STRICT_VOLUME_TOL = 1e-6;
const STRICT_BBOX_TOL_MM = 1e-4;
const SLOWER_RATIO = 1.25;
/** Below this, a row of main is often 25% slower than itself. */
const SLOWER_FLOOR_MS = 100;

function volumeDelta(r: ParityRow, c: ParityRow): number {
  return Math.abs((c.volume ?? 0) - (r.volume ?? 0)) / Math.max(1, Math.abs(r.volume ?? 1));
}

export function compareKernels(ref: ParityFile, cmp: ParityFile): Comparison {
  const byName = new Map(cmp.rows.map((r) => [r.name, r]));
  const problems: string[] = [];
  const lines: string[] = [];
  let refTotal = 0;
  let cmpTotal = 0;

  lines.push(
    `\n${cmp.kernel} vs ${ref.kernel}\n`,
    'scenario                  | ' +
      `${ref.kernel.padEnd(9)}| ${cmp.kernel.padEnd(9)}| ratio | volume Δ | closed | nm | verdict`,
    '-'.repeat(104)
  );

  for (const r of ref.rows) {
    const c = byName.get(r.name);
    if (!c) {
      problems.push(`${r.name}: missing from ${cmp.kernel}`);
      continue;
    }
    if (!r.ok || !c.ok) {
      problems.push(
        `${r.name}: ${!c.ok ? `${cmp.kernel} FAILED: ${c.error}` : `${ref.kernel} failed`}`
      );
      lines.push(
        `${r.name.padEnd(26)}| ${!c.ok ? 'ERROR: ' + (c.error ?? '').slice(0, 60) : 'ref failed'}`
      );
      continue;
    }
    refTotal += r.ms ?? 0;
    cmpTotal += c.ms ?? 0;

    const dv = volumeDelta(r, c);
    const dbb = Math.max(...(r.bbox ?? []).map((v, i) => Math.abs(v - (c.bbox ?? [])[i])));
    const closed = c.boundaryEdges === 0;
    const issues: string[] = [];
    if (dv > VOLUME_TOL) issues.push(`volume ${(dv * 100).toFixed(2)}%`);
    if (dbb > BBOX_TOL) issues.push(`bbox ${dbb.toFixed(3)}mm`);
    if (!closed) issues.push(`${c.boundaryEdges} boundary edges`);
    if (issues.length) problems.push(`${r.name}: ${issues.join(', ')}`);

    const ratio = (c.ms ?? 0) / Math.max(1, r.ms ?? 1);
    lines.push(
      `${r.name.padEnd(26)}| ${String(r.ms).padEnd(9)}| ${String(c.ms).padEnd(9)}| ` +
        `${ratio.toFixed(2)}x | ${(dv * 100).toFixed(3)}%   | ${closed ? 'yes' : 'NO '}    | ` +
        `${String(c.nonManifoldEdges).padEnd(3)}| ${issues.length ? 'FAIL ' + issues.join('; ') : 'ok'}`
    );
  }

  const refNm = ref.rows.filter((r) => (r.nonManifoldEdges ?? 0) > 0).length;
  const cmpNm = cmp.rows.filter((r) => (r.nonManifoldEdges ?? 0) > 0).length;
  lines.push(
    '-'.repeat(104),
    `TOTAL                     | ${String(refTotal).padEnd(9)}| ${String(cmpTotal).padEnd(9)}| ` +
      `${(cmpTotal / Math.max(1, refTotal)).toFixed(2)}x`,
    `\nnon-manifold scenarios: ${ref.kernel} ${refNm}, ${cmp.kernel} ${cmpNm}`,
    ...(problems.length
      ? [`\n${problems.length} PARITY PROBLEM(S):`, ...problems.map((p) => `  - ${p}`)]
      : ['\nGeometric parity: OK on every scenario.'])
  );
  return { lines, problems };
}

/** Every column that differs, as `column old → new`. */
function strictDifferences(r: ParityRow, c: ParityRow): string[] {
  const issues: string[] = [];
  for (const column of new Set([...Object.keys(r), ...Object.keys(c)])) {
    if (column === 'name' || column === 'ms') continue;
    const before = JSON.stringify(r[column]);
    const after = JSON.stringify(c[column]);
    if (before === after) continue;
    if (column === 'volume' && r.volume !== undefined && c.volume !== undefined) {
      if (volumeDelta(r, c) <= STRICT_VOLUME_TOL) continue;
    }
    if (column === 'bbox' && r.bbox?.length === c.bbox?.length) {
      const other = c.bbox ?? [];
      if (r.bbox?.every((v, i) => Math.abs(v - other[i]) <= STRICT_BBOX_TOL_MM)) continue;
    }
    issues.push(`${column} ${before} → ${after}`);
  }
  return issues;
}

export function compareStrict(ref: ParityFile, cmp: ParityFile): Comparison {
  const refByName = new Map(ref.rows.map((r) => [r.name, r]));
  const cmpByName = new Map(cmp.rows.map((r) => [r.name, r]));
  const problems: string[] = [];
  const brokenOnBoth: string[] = [];
  const slower: string[] = [];

  if (ref.kernel !== cmp.kernel) {
    problems.push(`the kernels differ: ${ref.kernel} → ${cmp.kernel}`);
  }
  for (const r of ref.rows) {
    const c = cmpByName.get(r.name);
    if (!c) {
      problems.push(`${r.name}: missing from the candidate`);
      continue;
    }
    const issues = strictDifferences(r, c);
    if (issues.length) problems.push(`${r.name}: ${issues.join(', ')}`);
    else if (!r.ok) brokenOnBoth.push(`${r.name}: ${r.error}`);

    const [before, after] = [r.ms ?? 0, c.ms ?? 0];
    if (after > before * SLOWER_RATIO && after - before > SLOWER_FLOOR_MS) {
      slower.push(`${r.name}: ${before} → ${after} ms`);
    }
  }
  for (const c of cmp.rows) {
    if (!refByName.has(c.name)) problems.push(`${c.name}: missing from the reference`);
  }
  if (ref.rows.length + cmp.rows.length === 0) problems.push('no rows to compare');

  const seconds = ({ rows }: ParityFile): string =>
    (rows.reduce((sum, r) => sum + (r.ms ?? 0), 0) / 1000).toFixed(1);
  const list = (title: string, items: readonly string[]): string[] =>
    items.length ? [`\n${items.length} ${title}:`, ...items.map((item) => `  - ${item}`)] : [];

  return {
    problems,
    lines: [
      `commit: reference ${ref.commit ?? 'unknown'}, candidate ${cmp.commit ?? 'unknown'}`,
      `rows: reference ${ref.rows.length}, candidate ${cmp.rows.length}`,
      `build time: reference ${seconds(ref)} s, candidate ${seconds(cmp)} s`,
      ...list('row(s) fail to build in the same way on both sides', brokenOnBoth),
      ...list('row(s) more than 25% slower (not a failure)', slower),
      ...list('DIFFERENCE(S)', problems),
      ...(problems.length ? [] : [`\n0 differences in ${ref.rows.length} rows.`]),
    ],
  };
}

/** Join the shard files of one side. Throws when they cannot be one full run. */
export function mergeShards(files: readonly ParityFile[]): ParityFile {
  for (const column of ['kernel', 'commit'] as const) {
    const values = [...new Set(files.map((f) => f[column] ?? 'unknown'))];
    if (values.length > 1) {
      throw new Error(`the files of one side differ in their ${column}: ${values.join(', ')}`);
    }
  }
  const rows = files.flatMap((f) => f.rows);
  const seen = new Set<string>();
  for (const { name } of rows) {
    if (seen.has(name)) throw new Error(`duplicate row "${name}"`);
    seen.add(name);
  }
  const shards = new Set(files.flatMap((f) => (f.shard ? [f.shard] : [])));
  for (const shard of shards) {
    const total = Number(shard.split('/')[1]);
    for (let i = 1; i <= total; i++) {
      if (!shards.has(`${i}/${total}`)) throw new Error(`shard ${i}/${total} is missing`);
    }
  }
  return { kernel: files[0]?.kernel ?? '', commit: files[0]?.commit, rows };
}

/** The files of each side, or null when the arguments make no sense. */
export function parseArgs(
  args: readonly string[]
): { strict: boolean; ref: string[]; cmp: string[] } | null {
  const strict = args.includes('--strict');
  const rest = args.filter((a) => a !== '--strict');
  const at = rest.indexOf('--against');
  if (at < 0 && rest.length !== 2) return null;
  const ref = rest.slice(0, at < 0 ? 1 : at);
  const cmp = rest.slice(at < 0 ? 1 : at + 1);
  if (!ref.length || !cmp.length) return null;
  if ([...ref, ...cmp].some((path) => path.startsWith('--'))) return null;
  return { strict, ref, cmp };
}

function main(): void {
  const args = parseArgs(process.argv.slice(2));
  if (!args) {
    console.error(
      'usage: compare-kernel-parity.ts [--strict] <reference.json> <candidate.json>\n' +
        '       compare-kernel-parity.ts [--strict] <reference.json...> --against <candidate.json...>'
    );
    process.exit(2);
  }
  const read = (paths: readonly string[]): ParityFile =>
    mergeShards(paths.map((path) => JSON.parse(readFileSync(path, 'utf8')) as ParityFile));
  const compare = args.strict ? compareStrict : compareKernels;
  const { lines, problems } = compare(read(args.ref), read(args.cmp));
  for (const line of lines) console.log(line);
  if (problems.length) process.exit(1);
}

// Only run as a CLI; the test suite imports the functions above.
if (process.argv[1]?.endsWith('compare-kernel-parity.ts')) main();
