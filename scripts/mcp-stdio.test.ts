import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { designFileJson } from '@/shared/plan/designLink';
import { printFilesTo } from './mcp-stdio';

describe('printFilesTo', () => {
  let dir: string;

  beforeEach(() => {
    dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gridfinity-mcp-')), 'out');
    vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  });

  afterEach(() => {
    fs.rmSync(path.dirname(dir), { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  it('writes the STL of a bin design and returns its path', async () => {
    const design = designFileJson({
      name: 'Local bin',
      params: { ...DEFAULT_BIN_PARAMS, width: 1, depth: 1, height: 3 },
    });

    const target = await printFilesTo(dir)(design, 'stl', 'bin');

    expect(target).not.toBeNull();
    expect(path.dirname(target ?? '')).toBe(dir);
    expect(target).toMatch(/\.stl$/);
    expect(fs.statSync(target ?? '').size).toBeGreaterThan(1000);
  }, 120_000);

  it('keeps an older file of the same name, and reuses one with the same content', async () => {
    const bin = (height: number): string =>
      designFileJson({
        name: '../Local bin',
        params: { ...DEFAULT_BIN_PARAMS, width: 1, depth: 1, height },
      });
    const make = printFilesTo(dir);

    const first = await make(bin(3), 'stl', 'bin');
    expect(await make(bin(3), 'stl', 'bin')).toBe(first);
    fs.writeFileSync(first ?? '', 'mine');
    const second = await make(bin(3), 'stl', 'bin');

    expect(second).not.toBe(first);
    expect(fs.readFileSync(first ?? '', 'utf8')).toBe('mine');
    expect(fs.readdirSync(dir)).toHaveLength(2);
    expect(path.dirname(second ?? '')).toBe(dir);
  }, 120_000);

  it('returns null and writes nothing for a file the app refuses', async () => {
    const target = await printFilesTo(dir)('{"not":"a design"}', 'stl', 'bin');

    expect(target).toBeNull();
    expect(fs.existsSync(dir)).toBe(false);
    expect(process.stderr.write).toHaveBeenCalledWith(
      expect.stringContaining('print file not made')
    );
  });
});
