import { describe, expect, it } from 'vitest';
import {
  compareKernels,
  compareStrict,
  mergeShards,
  parseArgs,
  type ParityFile,
  type ParityRow,
} from './compare-kernel-parity';

const BIN: ParityRow = {
  name: 'scoop/deep/export/bin',
  ok: true,
  ms: 100,
  volume: 20_000,
  bbox: [-20.75, -20.75, 0, 20.75, 20.75, 21],
  triangles: 1200,
  vertexHash: 'aaaa',
  tags: { BASE: 900, SCOOP: 300 },
  shells: 1,
  boundaryEdges: 0,
};
const LID: ParityRow = { ...BIN, name: 'scoop/deep/export/lid', vertexHash: 'bbbb' };
const BROKEN: ParityRow = { name: 'scoop/broken/export/bin', ok: false, ms: 3, error: 'no wire' };

const file = (...rows: ParityRow[]): ParityFile => ({ kernel: 'occt-wasm', rows });
const strict = (ref: ParityRow[], cmp: ParityRow[]): readonly string[] =>
  compareStrict(file(...ref), file(...cmp)).problems;

describe('compareStrict', () => {
  it('passes two equal files, in any row order', () => {
    expect(strict([BIN, LID, BROKEN], [BROKEN, LID, BIN])).toEqual([]);
  });

  it('fails on two kernels, even with equal rows', () => {
    const other = { ...file(BIN), kernel: 'brepkit' };
    expect(compareStrict(file(BIN), other).problems).toEqual([
      'the kernels differ: occt-wasm → brepkit',
    ]);
  });

  it('names the commit that each side was built from', () => {
    const { lines } = compareStrict(
      { ...file(BIN), commit: '0a4446a35' },
      { ...file(BIN), commit: '1b5557b46-dirty' }
    );
    expect(lines[0]).toBe('commit: reference 0a4446a35, candidate 1b5557b46-dirty');
  });

  it('fails on a volume that moves by more than one part in a million', () => {
    expect(strict([BIN], [{ ...BIN, volume: 20_000.01 }])).toEqual([]);
    expect(strict([BIN], [{ ...BIN, volume: 20_000.03 }])).toEqual([
      expect.stringMatching(/^scoop\/deep\/export\/bin: volume 20000 → 20000\.03/),
    ]);
  });

  it('fails on a bound that moves by more than 1e-4 mm', () => {
    const moved = (by: number): ParityRow => ({
      ...BIN,
      bbox: [-20.75, -20.75, 0, 20.75, 20.75, 21 + by],
    });
    expect(strict([BIN], [moved(0.00005)])).toEqual([]);
    expect(strict([BIN], [moved(0.0002)])).toEqual([expect.stringContaining('bbox')]);
  });

  it.each([
    ['vertexHash', 'cccc'],
    ['triangles', 1201],
    ['tags', { BASE: 901, SCOOP: 299 }],
    ['shells', 2],
    ['boundaryEdges', 4],
    ['aColumnAddedLater', 1],
  ])('fails on a changed %s', (column, value) => {
    expect(strict([BIN], [{ ...BIN, [column]: value }])).toEqual([
      expect.stringContaining(`${BIN.name}: ${column} `),
    ]);
  });

  it('fails on a volume or bounds that only one side has', () => {
    const { volume: _volume, bbox: _bbox, ...bare } = BIN;
    expect(strict([BIN], [bare])).toHaveLength(1);
    expect(strict([bare], [BIN])).toHaveLength(1);
  });

  it('fails on a row that is missing on either side', () => {
    expect(strict([BIN, LID], [BIN])).toEqual([`${LID.name}: missing from the candidate`]);
    expect(strict([BIN], [BIN, LID])).toEqual([`${LID.name}: missing from the reference`]);
  });

  it('fails on a changed error, and on a build that starts or stops to fail', () => {
    expect(strict([BROKEN], [{ ...BROKEN, error: 'no face' }])).toEqual([
      expect.stringContaining('error "no wire" → "no face"'),
    ]);
    const fixed: ParityRow = { ...BIN, name: BROKEN.name };
    expect(strict([BROKEN], [fixed])).toHaveLength(1);
    expect(strict([fixed], [BROKEN])).toHaveLength(1);
  });

  it('counts the rows that fail with the same error on both sides', () => {
    const { lines } = compareStrict(file(BIN, BROKEN), file(BIN, BROKEN));
    expect(lines.join('\n')).toContain('1 row(s) fail to build in the same way on both sides');
  });

  it('fails when there is nothing to compare', () => {
    expect(strict([], [])).toEqual(['no rows to compare']);
  });

  it('lists a row that got slower, and does not fail on it', () => {
    const { lines, problems } = compareStrict(file(BIN, LID), file({ ...BIN, ms: 300 }, LID));
    expect(problems).toEqual([]);
    expect(lines.join('\n')).toContain('scoop/deep/export/bin: 100 → 300 ms');
    expect(lines.join('\n')).not.toContain('scoop/deep/export/lid: ');
  });
});

describe('mergeShards', () => {
  const shard = (name: string, ...rows: ParityRow[]): ParityFile => ({
    ...file(...rows),
    shard: name,
  });

  it('joins the shards of one side', () => {
    const commit = '0a4446a35';
    const shards = [shard('1/2', BIN), shard('2/2', LID)].map((f) => ({ ...f, commit }));
    expect(mergeShards(shards)).toEqual({ kernel: 'occt-wasm', commit, rows: [BIN, LID] });
  });

  it('refuses a name that occurs twice', () => {
    expect(() => mergeShards([file(BIN), file(BIN)])).toThrow(/duplicate row .*deep/);
  });

  it('refuses a set of shards with a gap, which both sides could share', () => {
    expect(() => mergeShards([shard('1/3', BIN), shard('3/3', LID)])).toThrow(
      'shard 2/3 is missing'
    );
  });

  it.each([
    ['a shard twice', ['1/2', '1/2', '2/2']],
    ['shards of two runs', ['1/2', '2/2', '1/3', '2/3', '3/3']],
    ['a full run with a shard', [undefined, '1/1']],
    ['a shard with no total', ['1']],
  ])('refuses %s', (_, labels) => {
    const files = labels.map((label, i) => ({
      ...file({ ...BIN, name: `row ${i}` }),
      shard: label,
    }));
    expect(() => mergeShards(files)).toThrow(/not one set of shards/);
  });

  it.each([
    ['commit', '0a4446a35', '1b5557b46'],
    ['kernel', 'occt-wasm', 'brepkit'],
    ['filter', '/lid$', '^baseplate/'],
  ])('refuses shards that differ in their %s', (column, first, second) => {
    const shards = [
      { ...shard('1/2', BIN), [column]: first },
      { ...shard('2/2', LID), [column]: second },
    ];
    expect(() => mergeShards(shards)).toThrow(
      `the files of one side differ in their ${column}: ${first}, ${second}`
    );
  });
});

describe('parseArgs', () => {
  it('reads one file for each side', () => {
    expect(parseArgs(['a.json', 'b.json'])).toEqual({
      strict: false,
      ref: ['a.json'],
      cmp: ['b.json'],
    });
  });

  it('splits several shard files at --against', () => {
    expect(parseArgs(['--strict', 'a1', 'a2', '--against', 'b1', 'b2'])).toEqual({
      strict: true,
      ref: ['a1', 'a2'],
      cmp: ['b1', 'b2'],
    });
  });

  it.each([[[]], [['a']], [['a', 'b', 'c']], [['a', '--against']], [['--strct', 'a', 'b']]])(
    'refuses %j',
    (args) => {
      expect(parseArgs(args)).toBeNull();
    }
  );
});

describe('compareKernels', () => {
  const kernels = (ref: ParityRow[], cmp: ParityRow[]): readonly string[] =>
    compareKernels(file(...ref), { kernel: 'brepkit', rows: cmp }).problems;

  it('keeps the loose limits, and ignores triangles and hashes', () => {
    const other = { ...BIN, volume: 20_080, triangles: 9, vertexHash: 'zzzz' };
    expect(kernels([BIN], [other])).toEqual([]);
    expect(kernels([BIN], [{ ...BIN, volume: 20_200 }])).toEqual([`${BIN.name}: volume 1.00%`]);
  });

  it('reports a row that the candidate lacks, and ignores one that only it has', () => {
    expect(kernels([BIN, LID], [BIN])).toEqual([`${LID.name}: missing from brepkit`]);
    expect(kernels([BIN], [BIN, LID])).toEqual([]);
  });
});
