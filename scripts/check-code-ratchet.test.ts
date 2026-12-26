import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { compare, findSites, isCounted, run } from './check-code-ratchet';
import type { Counts, Site, Sites } from './check-code-ratchet';

const silentLines = (source: string): readonly number[] =>
  findSites('src/a.ts', source).silentCatch.map(({ line }) => line);
const castLines = (source: string): readonly number[] =>
  findSites('src/a.ts', source).doubleCast.map(({ line }) => line);

describe('findSites: silent catches', () => {
  it('reports the line of a catch with no binding and no comment', () => {
    expect(silentLines('try {\n  f();\n} catch {\n  g();\n}\n')).toEqual([3]);
  });

  it.each([
    ['a line comment', 'try { f(); } catch {\n  // the cache is optional\n}'],
    ['a block comment', 'try { f(); } catch { /* the cache is optional */ }'],
    ['a comment at the end of a line', 'try { f(); } catch {\n  g(); // the cache is optional\n}'],
    [
      'a comment deeper in the block',
      'try { f(); } catch {\n  if (a) {\n    // the cache is optional\n    g();\n  }\n}',
    ],
    ['a doc comment', 'try { f(); } catch {\n  /** the cache is optional */\n  const a = 1;\n}'],
  ])('accepts %s inside the catch', (_label, source) => {
    expect(silentLines(source)).toEqual([]);
  });

  it.each([
    ['above the try', '// the cache is optional\ntry { f(); } catch {}'],
    ['in the try block', 'try { f(); /* the cache is optional */ } catch {}'],
    ['after the closing brace', 'try { f(); } catch {} // the cache is optional'],
  ])('does not accept a comment %s', (_label, source) => {
    expect(silentLines(source)).toHaveLength(1);
  });

  it('does not take text for a comment', () => {
    expect(silentLines("try { f(); } catch { g('https://example.com /* no */'); }")).toEqual([1]);
    expect(silentLines('try { f(); } catch { g(`// ${a} // no`); }')).toEqual([1]);
  });

  it('does not accept a comment without a word', () => {
    expect(silentLines('try { f(); } catch {\n  //\n}')).toEqual([1]);
  });

  it('ignores a catch that binds the error', () => {
    expect(silentLines('try { f(); } catch (error) { report(error); }')).toEqual([]);
  });

  it('lets a comment explain only the innermost catch around it', () => {
    const inner = 'try { f(); } catch {\n  try { g(); } catch {\n    // best effort\n  }\n}';
    expect(silentLines(inner)).toEqual([1]);

    const outer = 'try { f(); } catch {\n  // best effort\n  try { g(); } catch {}\n}';
    expect(silentLines(outer)).toEqual([3]);

    expect(silentLines('try { f(); } catch {\n  try { g(); } catch {}\n}')).toEqual([1, 2]);
  });
});

describe('findSites: double casts', () => {
  it('reports the line of each cast through unknown', () => {
    expect(castLines('const a = b as unknown as Foo;\nconst c = (d as unknown) as Foo;')).toEqual([
      1, 2,
    ]);
  });

  it('finds a cast that the formatter split over lines', () => {
    expect(
      castLines('const a = {\n  b: 1,\n} as unknown as Record<\n  string,\n  Foo\n>;')
    ).toEqual([3]);
  });

  it('ignores a cast in a string or a comment', () => {
    expect(castLines("const a = 'b as unknown as Foo'; // b as unknown as Foo")).toEqual([]);
  });

  it('ignores a single cast', () => {
    expect(castLines('const a = b as unknown;\nconst c = d as Foo;')).toEqual([]);
  });
});

describe('isCounted', () => {
  it.each(['src/a.ts', 'src/a/B.tsx', 'api/sync/[id].ts', 'src/a/latest.ts'])(
    'counts %s',
    (file) => {
      expect(isCounted(file)).toBe(true);
    }
  );

  it.each([
    'src/a.test.ts',
    'src/a/B.rename.test.tsx',
    'src/test/setup.ts',
    'src/a/__kernel-tests__/kernelInit.ts',
    'src/a/__tests__/helper.ts',
    'src/a/B.visual.tsx',
    'src/a/b.testUtils.ts',
    'api/_lib/binFiles/_generated/server.ts',
    'src/a.css',
    'scripts/a.ts',
    'e2e/a.ts',
  ])('skips %s', (file) => {
    expect(isCounted(file)).toBe(false);
  });
});

describe('compare', () => {
  const recorded: Counts = { silentCatch: { 'src/a.ts': 3 }, doubleCast: { 'src/a.ts': 1 } };
  const sites = (count: number): Site[] =>
    Array.from({ length: count }, (_, i) => ({ line: i + 1, text: '' }));
  const tree = (files: Record<string, readonly [silent: number, casts: number]>) =>
    new Map<string, Sites>(
      Object.entries(files).map(([file, [silent, casts]]) => [
        file,
        { silentCatch: sites(silent), doubleCast: sites(casts) },
      ])
    );

  it('passes when nothing changed', () => {
    expect(compare(recorded, tree({ 'src/a.ts': [3, 1] }))).toEqual({ grown: [], lower: [] });
  });

  it('fails on one more catch, and names the file and its lines', () => {
    expect(compare(recorded, tree({ 'src/a.ts': [4, 1] })).grown).toEqual([
      {
        kind: 'silentCatch',
        recorded: 3,
        found: 4,
        above: [{ file: 'src/a.ts', recorded: 3, lines: [1, 2, 3, 4] }],
      },
    ]);
  });

  it('fails on a catch in a new file', () => {
    const { grown } = compare(recorded, tree({ 'src/a.ts': [3, 1], 'src/b.ts': [1, 0] }));

    expect(grown.map((g) => g.above.map((a) => a.file))).toEqual([['src/b.ts']]);
  });

  it('passes a moved file and a split file with the same total', () => {
    expect(compare(recorded, tree({ 'src/b.ts': [3, 1] })).grown).toEqual([]);
    expect(
      compare(recorded, tree({ 'src/a.ts': [1, 0], 'src/b.ts': [1, 1], 'src/c.ts': [1, 0] })).grown
    ).toEqual([]);
  });

  it('reports one fewer without failing', () => {
    expect(compare(recorded, tree({ 'src/a.ts': [2, 1] }))).toEqual({
      grown: [],
      lower: [{ kind: 'silentCatch', recorded: 3, found: 2 }],
    });
  });

  it('does not trade a catch for a cast', () => {
    const { grown } = compare(recorded, tree({ 'src/a.ts': [2, 2] }));

    expect(grown.map((g) => g.kind)).toEqual(['doubleCast']);
  });
});

describe('run', () => {
  const silent = (body: string): string => `try {\n  f();\n} catch {\n  ${body}\n}\n`;
  const SILENT = silent('g();');
  const repos: string[] = [];

  function git(dir: string, ...args: string[]): void {
    execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...args], {
      cwd: dir,
      stdio: 'ignore',
    });
  }

  const write = (dir: string, file: string, text: string): void =>
    writeFileSync(join(dir, file), text);
  const stored = (dir: string): string =>
    readFileSync(join(dir, 'scripts/code-ratchet.json'), 'utf8');

  /** A repo with one recorded silent catch, in src/a.ts. */
  function repo(): string {
    const dir = mkdtempSync(join(tmpdir(), 'code-ratchet-'));
    repos.push(dir);
    mkdirSync(join(dir, 'src'));
    mkdirSync(join(dir, 'scripts'));
    git(dir, 'init', '-q', '-b', 'main');
    write(dir, 'src/a.ts', SILENT);
    git(dir, 'add', '.');
    run(dir, 'update');
    git(dir, 'add', '.');
    git(dir, 'commit', '-qm', 'init');
    return dir;
  }

  afterEach(() => {
    for (const dir of repos.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it('records the counts only on update', () => {
    const dir = repo();
    const before = stored(dir);
    expect(JSON.parse(before)).toEqual({ silentCatch: { 'src/a.ts': 1 }, doubleCast: {} });

    write(dir, 'src/a.ts', 'f();\n');
    git(dir, 'add', '.');
    for (const mode of ['staged', 'all'] as const) {
      const result = run(dir, mode);
      expect(result.ok).toBe(true);
      expect(result.report).toContain('--update');
    }
    expect(stored(dir)).toBe(before);

    run(dir, 'update');
    expect(JSON.parse(stored(dir))).toEqual({ silentCatch: {}, doubleCast: {} });
  });

  it('refuses a staged silent catch, and says where it is and what to do', () => {
    const dir = repo();
    write(dir, 'src/b.ts', SILENT);
    git(dir, 'add', '.');

    const { ok, report } = run(dir, 'staged');

    expect(ok).toBe(false);
    expect(report).toContain('src/b.ts:3');
    expect(report).not.toContain('src/a.ts');
    expect(report).toMatch(/bind the error and report it/i);
    expect(report).toMatch(/comment/i);
  });

  it('judges what is staged, not what is on disk', () => {
    const dir = repo();
    write(dir, 'src/b.ts', SILENT);
    git(dir, 'add', '.');
    write(dir, 'src/b.ts', 'f();\n');
    expect(run(dir, 'staged').ok).toBe(false);

    git(dir, 'add', '.');
    write(dir, 'src/b.ts', SILENT);
    expect(run(dir, 'staged').ok).toBe(true);
  });

  it('judges the record that is staged, not the one on disk', () => {
    const dir = repo();
    write(dir, 'src/b.ts', SILENT);
    git(dir, 'add', '.');
    run(dir, 'update');
    expect(run(dir, 'staged').ok).toBe(false);

    git(dir, 'add', '.');
    expect(run(dir, 'staged').ok).toBe(true);
  });

  it('refuses a lower record without the code that it was made from', () => {
    const dir = repo();
    write(dir, 'src/a.ts', 'f();\n');
    run(dir, 'update');
    git(dir, 'add', 'scripts');

    const { ok, report } = run(dir, 'staged');

    expect(ok).toBe(false);
    expect(report).toContain('src/a.ts:3');
    expect(report).not.toContain('Added or edited');
  });

  it('refuses a new catch at the old path of a moved file', () => {
    const dir = repo();
    git(dir, 'mv', 'src/a.ts', 'src/b.ts');
    git(dir, 'commit', '-qm', 'move it');
    write(dir, 'src/a.ts', SILENT);
    git(dir, 'add', '.');

    const { ok, report } = run(dir, 'staged');

    expect(ok).toBe(false);
    expect(report).toContain('src/a.ts:3');
    expect(report).not.toContain('src/b.ts');
  });

  it('names the new catch, and not an older one that took the room of a cleanup', () => {
    const dir = repo();
    write(dir, 'src/a.ts', silent('// the cache is optional'));
    git(dir, 'commit', '-qam', 'explain it');
    write(dir, 'src/b.ts', SILENT);
    git(dir, 'add', '.');
    expect(run(dir, 'staged').ok).toBe(true);
    git(dir, 'commit', '-qm', 'add one');
    write(dir, 'src/a.ts', silent('// the cache is optional') + SILENT);
    git(dir, 'add', '.');

    const { ok, report } = run(dir, 'staged');

    expect(ok).toBe(false);
    expect(report).toContain('src/a.ts:8');
    expect(report).not.toContain('src/b.ts');
  });

  it('names the new catch, and not the code that the same commit moves', () => {
    const dir = repo();
    git(dir, 'mv', 'src/a.ts', 'src/b.ts');
    write(dir, 'src/a.ts', silent('h();'));
    git(dir, 'add', '.');

    const { ok, report } = run(dir, 'staged');

    expect(ok).toBe(false);
    expect(report).toContain('src/a.ts:3');
    expect(report).not.toContain('src/b.ts');
  });

  it('names the new catch when the same commit renames a file', () => {
    const dir = repo();
    git(dir, 'mv', 'src/a.ts', 'src/b.ts');
    write(dir, 'src/c.ts', silent('h();'));
    git(dir, 'add', '.');

    const { report } = run(dir, 'staged');

    expect(report).toContain('src/c.ts:3');
    expect(report).not.toContain('src/b.ts');
  });

  it('tells a new cast from one that the same commit moves', () => {
    const dir = repo();
    write(dir, 'src/a.ts', 'const a = b as unknown as Foo;\n');
    git(dir, 'add', '.');
    run(dir, 'update');
    git(dir, 'add', '.');
    git(dir, 'commit', '-qm', 'record a cast');
    git(dir, 'mv', 'src/a.ts', 'src/b.ts');
    write(dir, 'src/a.ts', '\nconst a = c as unknown as Foo;\n');
    git(dir, 'add', '.');

    const { ok, report } = run(dir, 'staged');

    expect(ok).toBe(false);
    expect(report).toContain('src/a.ts:2');
    expect(report).not.toContain('src/b.ts');
  });

  it('leaves out the old catches of a file, but lists each one that is equal to the new one', () => {
    const dir = repo();
    write(dir, 'src/a.ts', silent('h();') + SILENT);
    git(dir, 'add', '.');
    const different = run(dir, 'staged').report;
    expect(different).toContain('src/a.ts:3');
    expect(different).not.toContain('src/a.ts:8');

    write(dir, 'src/a.ts', SILENT + SILENT);
    git(dir, 'add', '.');
    const equal = run(dir, 'staged').report;
    expect(equal).toContain('src/a.ts:3');
    expect(equal).toContain('src/a.ts:8');
  });

  it('names a catch that lost its comment', () => {
    const dir = repo();
    write(dir, 'src/b.ts', silent('// the cache is optional'));
    git(dir, 'add', '.');
    git(dir, 'commit', '-qm', 'add an explained one');
    write(dir, 'src/b.ts', silent(''));
    git(dir, 'add', '.');

    expect(run(dir, 'staged').report).toContain('src/b.ts:3');
  });

  it('also names the older growth when the commit does not explain all of it', () => {
    const dir = repo();
    write(dir, 'src/b.ts', SILENT);
    git(dir, 'add', '.');
    git(dir, 'commit', '-qm', 'add one without the hook');
    write(dir, 'src/c.ts', SILENT);
    git(dir, 'add', '.');

    const { report } = run(dir, 'staged');

    const [own, older] = report.split('Above the record');
    expect(own).toContain('src/c.ts:3');
    expect(own).not.toContain('src/b.ts');
    expect(older).toContain('src/b.ts:3');
  });

  it('names what a branch adds when it knows the base, and says how when it does not', () => {
    const dir = repo();
    git(dir, 'mv', 'src/a.ts', 'src/b.ts');
    git(dir, 'commit', '-qm', 'move it');
    git(dir, 'checkout', '-qb', 'work');
    write(dir, 'src/a.ts', SILENT);
    git(dir, 'add', '.');
    git(dir, 'commit', '-qm', 'add one without the hook');
    write(dir, 'src/c.ts', 'f();\n');
    git(dir, 'add', '.');
    git(dir, 'commit', '-qm', 'add something else');

    const without = run(dir, 'all');
    expect(without.ok).toBe(false);
    expect(without.report).toContain('src/b.ts:3');
    expect(without.report).toContain('--base=origin/main');

    const { ok, report } = run(dir, 'all', 'main');
    expect(ok).toBe(false);
    expect(report).toContain('src/a.ts:3');
    expect(report).not.toContain('src/b.ts');
  });

  it('does not take what the base branch did since for a change of this one', () => {
    const dir = repo();
    write(dir, 'src/b.ts', silent('h();'));
    git(dir, 'add', '.');
    run(dir, 'update');
    git(dir, 'add', '.');
    git(dir, 'commit', '-qm', 'record one more');
    git(dir, 'checkout', '-qb', 'work');
    write(dir, 'src/c.ts', SILENT);
    git(dir, 'add', '.');
    git(dir, 'commit', '-qm', 'add one without the hook');
    git(dir, 'checkout', '-q', 'main');
    git(dir, 'rm', '-q', 'src/b.ts');
    git(dir, 'commit', '-qm', 'remove one');
    git(dir, 'checkout', '-q', 'work');

    const { report } = run(dir, 'all', 'main');

    expect(report).toContain('src/c.ts:3');
    expect(report).not.toContain('src/b.ts');
  });

  it('passes a renamed file', () => {
    const dir = repo();
    git(dir, 'mv', 'src/a.ts', 'src/b.ts');
    expect(run(dir, 'staged').ok).toBe(true);
  });

  it('passes a move that is spread over two commits', () => {
    const dir = repo();
    write(dir, 'src/a.ts', 'f();\n');
    git(dir, 'add', '.');
    git(dir, 'commit', '-qm', 'take it out');
    write(dir, 'src/b.ts', SILENT);
    git(dir, 'add', '.');
    expect(run(dir, 'staged').ok).toBe(true);
  });
});
