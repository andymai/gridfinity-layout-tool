import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { STAGING_ID } from '@/core/constants';
import { LAYOUT_HASH_PREFIX, decodeLayoutLink } from '@/shared/plan/layoutLink';
import { expectOk } from '@/test/testUtils';
import { checkLayoutData, checkLayoutInput } from '../contract/layoutFile';
import { runCheckLayout } from './layoutFile';

const context = { origin: 'https://example.test' };

const file = (): Record<string, unknown> => ({
  version: '1.0',
  name: 'Bit drawer',
  drawer: { width: 3, depth: 2, height: 6 },
  printBedSize: 256,
  gridUnitMm: 42,
  heightUnitMm: 7,
  categories: [{ id: 'cat', name: 'Bits', color: '#3b82f6' }],
  layers: [
    { id: 'base', name: 'Base', height: 3 },
    { id: 'top', name: 'Top', height: 3 },
  ],
  bins: [
    bin('a', 'base', 0, 0, { label: 'PH2' }),
    bin('b', 'top', 0, 0, { label: 'Spare' }),
    bin('c', STAGING_ID, 0, 0, { label: 'Later' }),
  ],
});

function bin(id: string, layerId: string, x: number, y: number, more: object = {}): object {
  return { id, layerId, x, y, width: 1, depth: 1, height: 3, category: 'cat', notes: '', ...more };
}

const run = (layout: Record<string, unknown>) =>
  runCheckLayout(checkLayoutInput.parse({ layout }), context);

describe('runCheckLayout', () => {
  it('gives the bins by layer, the stash and a link that holds the file', async () => {
    const result = run(file());
    expect(result.isError).toBe(false);
    const data = checkLayoutData.parse(result.data);
    expect(data.bins.map((b) => [b.label, b.layer, b.color])).toEqual([
      ['PH2', 1, '#3b82f6'],
      ['Spare', 2, '#3b82f6'],
    ]);
    expect(data.stashed).toEqual(['Later']);
    expect(data.findings.map((finding) => finding.code)).toEqual(['binsInStash']);
    expect(result.content).toContain('The app takes "Bit drawer": a 3 x 2 unit grid');
    expect(result.content).toContain('1 bin waits in the stash');
    expect(result.map?.bins).toHaveLength(2);
    expect(data.link.startsWith(`https://example.test/${LAYOUT_HASH_PREFIX}`)).toBe(true);
    const carried = expectOk(await decodeLayoutLink(data.link.slice(data.link.indexOf('=') + 1)));
    expect(JSON.parse(carried)).toEqual(file());
  });

  it('says so when the placement checks find nothing, and draws no map without a bin', () => {
    const result = run({ ...file(), bins: [] });
    expect(result.content).toContain('The placement checks of the app found nothing.');
    expect(result.map).toBeNull();
  });

  it('finds a stack that is taller than the drawer, which the import takes', () => {
    const tall = { ...file(), drawer: { width: 3, depth: 2, height: 5 } };
    const result = run(tall);
    expect(result.isError).toBe(false);
    expect(result.data?.findings.map((finding) => finding.code)).toContain('binTooTall');
  });

  it('lists each error of a file that the app refuses', () => {
    const result = run({
      ...file(),
      bins: [bin('a', 'base', 0, 0), bin('b', 'base', 0, 0), bin('c', 'base', 5, 0)],
    });
    expect(result.isError).toBe(true);
    expect(result.data).toBeUndefined();
    expect(result.content).toContain('- Bin 1 collides with another bin');
    expect(result.content).toContain('- Bin 2 ');
    expect(result.content).toContain('from 0');
  });

  it('shows 30 errors at most', () => {
    const bins = Array.from({ length: 40 }, (_, i) => bin(`b${i}`, 'nowhere', 0, 0));
    const result = run({ ...file(), bins });
    expect(result.content.match(/^- Bin /gm)).toHaveLength(30);
    expect(result.content).toContain('- and 10 more.');
  });

  it('counts the bin designs that the link carries, and leaves an assembly out', () => {
    const result = run({
      ...file(),
      linkedDesigns: [
        { id: 'pens', name: 'Pen tray', params: {} },
        { id: 'rack', name: 'Rack', kind: 'assembly', envelope: {}, structure: {} },
      ],
    });
    expect(result.data?.designs).toBe(1);
    expect(result.content).toContain('The link carries 1 bin design.');
    expect(result.content).toContain('1 assembly design stays out');
  });

  it('refuses a layout that is too large for a link', () => {
    let seed = 1;
    const noise = (): string => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed.toString(36);
    };
    const bins = Array.from({ length: 2 }, (_, i) =>
      bin(`b${i}`, STAGING_ID, 0, 0, { notes: Array.from({ length: 2000 }, noise).join('') })
    );
    const result = run({ ...file(), bins });
    expect(result.isError).toBe(true);
    expect(result.content).toContain('too large for a link');
  });

  it('refuses a file over the size limit at the schema', () => {
    const huge = { ...file(), purpose: 'a'.repeat(300 * 1024) };
    expect(checkLayoutInput.safeParse({ layout: huge }).success).toBe(false);
    expect(checkLayoutInput.safeParse({ layout: ['not', 'a', 'file'] }).success).toBe(false);
  });

  it('takes the two example files of the format', () => {
    for (const name of ['layout-minimal', 'layout-full']) {
      const example = JSON.parse(
        readFileSync(`docs/schemas/examples/${name}.json`, 'utf8')
      ) as Record<string, unknown>;
      expect(run(example).isError, name).toBe(false);
    }
  });
});
