import { describe, expect, it } from 'vitest';
import { DESIGN_READER_LIMITS, myDesignsData, readMyDesignData } from '../contract/designReader';
import { listStoredDesigns, readStoredDesign } from './storedDesigns';

const DAY = Date.UTC(2026, 10, 3, 12);
const params = {
  width: 2,
  depth: 1,
  height: 3,
  style: 'standard',
  walls: { front: { width: 50 } },
};
const bin = { id: 'bin', modifiedAt: DAY, design: { name: 'Screw bin', params, tags: [] } };
const rack = {
  id: 'rack',
  modifiedAt: DAY - 1000,
  design: { name: 'Rack', kind: 'assembly', envelope: {}, structure: {} },
};
const bare = { id: 'old', modifiedAt: DAY - 2000, design: params };

describe('listStoredDesigns', () => {
  it('lists the newest first, with the size of each parametric bin', () => {
    const output = listStoredDesigns(9, [bare, bin, rack]);
    const data = myDesignsData.parse(output.data);
    expect(data.total).toBe(9);
    expect(data.designs).toEqual([
      {
        id: 'bin',
        name: 'Screw bin',
        open: false,
        size: { width: 2, depth: 1, height: 3 },
        linkedBins: 0,
        modified: '2026-11-03',
      },
      { id: 'rack', name: 'Rack', open: false, size: null, linkedBins: 0, modified: '2026-11-03' },
      {
        id: 'old',
        name: 'Untitled Bin',
        open: false,
        size: { width: 2, depth: 1, height: 3 },
        linkedBins: 0,
        modified: '2026-11-03',
      },
    ]);
    expect(output.content).toContain('"Screw bin" (id "bin"): 2 x 1 units, 3u tall');
    expect(output.content).toContain('not a parametric bin');
    expect(output.content).not.toContain('open layout');
  });

  it('leaves out a stored value that is no design, and says so for an empty account', () => {
    const output = listStoredDesigns(1, [{ id: 'x', modifiedAt: DAY, design: 'text' }]);
    expect(output.data).toEqual({ total: 1, designs: [] });
    expect(listStoredDesigns(0, []).content).toContain('no saved bin designs');
  });

  it('holds a long name and a bad size to the limits of the result', () => {
    const output = listStoredDesigns(1, [
      { id: 'x', modifiedAt: 0, design: { name: 'n'.repeat(500), params: { width: 1e9 } } },
    ]);
    const data = myDesignsData.parse(output.data);
    expect(data.designs[0]).toMatchObject({ size: null, modified: null });
    expect(data.designs[0].name).toHaveLength(64);
  });
});

describe('readStoredDesign', () => {
  it('gives the settings as the account stores them', () => {
    const output = readStoredDesign(bin);
    const data = readMyDesignData.parse(output.data);
    expect(data.missing).toBeNull();
    expect(data.design).toMatchObject({
      id: 'bin',
      name: 'Screw bin',
      open: false,
      modified: '2026-11-03',
      settings: params,
    });
    expect(output.content).toContain('"walls":{"front":{"width":50}}');
  });

  it('reads the bare settings that an old app saved', () => {
    expect(readStoredDesign(bare).data?.design?.settings).toEqual(params);
  });

  it.each([
    ['an id that the account does not have', null, 'notFound'],
    ['a value that is no design', { id: 'x', modifiedAt: DAY, design: 7 }, 'notFound'],
    ['a design that is not a parametric bin', rack, 'notBin'],
  ] as const)('gives no design for %s', (_name, stored, missing) => {
    expect(readStoredDesign(stored).data).toEqual({ design: null, missing });
  });

  it('cuts a long list, leaves out mesh data, and stays in the limits of the result', () => {
    const huge = {
      ...params,
      meshAssets: { a: 'x'.repeat(5000) },
      cutouts: Array.from({ length: 500 }, (_, n) => ({ n, text: 't'.repeat(900) })),
      __proto__: null,
    };
    const output = readStoredDesign({ id: 'big', modifiedAt: DAY, design: { params: huge } });
    const data = readMyDesignData.parse(output.data);
    expect(data.design?.settings).not.toHaveProperty('meshAssets');
    expect(data.design?.cut).toEqual([{ path: 'cutouts', total: 500 }]);
    expect(new TextEncoder().encode(JSON.stringify(data)).length).toBeLessThanOrEqual(
      DESIGN_READER_LIMITS.BYTES
    );
  });

  it('drops a key that an assignment makes a prototype', () => {
    const hostile = JSON.parse(
      '{"params":{"width":1,"__proto__":{"x":1},"label":{"constructor":{"y":2}}}}'
    ) as unknown;
    const settings = readStoredDesign({ id: 'x', modifiedAt: DAY, design: hostile }).data?.design
      ?.settings;
    expect(settings).toEqual({ width: 1, label: {} });
    expect(Object.getPrototypeOf(settings)).toBe(Object.prototype);
  });
});
