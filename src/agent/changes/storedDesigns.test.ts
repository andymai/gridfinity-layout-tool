import { describe, expect, it } from 'vitest';
import { DESIGN_READER_LIMITS, myDesignsData, readMyDesignData } from '../contract/designReader';
import {
  createAssemblyPartNode,
  DEFAULT_ASSEMBLY_STRUCTURE,
  DEFAULT_PART_TRANSFORM,
} from '@/shared/items/assembly/descriptor';
import type { AssemblyPartNode, AssemblyStructure } from '@/shared/types/assembly';
import {
  listStoredDesigns,
  readStoredDesign,
  storedDesignHeight,
} from '@/agent/changes/storedDesigns';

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

describe('storedDesignHeight', () => {
  const envelope = { width: 4, depth: 2, gridUnitMm: 42, heightUnitMm: 7 };
  const post = (id: string, over: Partial<AssemblyPartNode> = {}): AssemblyPartNode =>
    ({
      ...createAssemblyPartNode('post', id, DEFAULT_PART_TRANSFORM),
      ...over,
    }) as AssemblyPartNode;
  const assembly = (over: Partial<AssemblyStructure>, env: unknown = envelope): unknown => ({
    name: 'Holder',
    kind: 'assembly',
    envelope: env,
    structure: { ...DEFAULT_ASSEMBLY_STRUCTURE, base: { floorThickness: 1 }, ...over },
  });

  it('is 1 for an assembly with a floor of 1 mm and no parts', () => {
    expect(storedDesignHeight(assembly({}))).toBe(1);
  });

  it.each([
    ['one post of 40 mm', { parts: [post('a')] }, envelope, 7],
    ['a post on a post', { parts: [post('a', { children: [post('b')] })] }, envelope, 13],
    ['a height unit of 5 mm', { parts: [post('a')] }, { ...envelope, heightUnitMm: 5 }, 10],
    [
      'a wedge over the depth',
      { base: { floorThickness: 1, wedge: { angleDeg: 10, lowEdge: 'front' } } },
      envelope,
      3,
    ],
  ] as const)('gives the height of the app for %s', (_name, over, env, height) => {
    expect(storedDesignHeight(assembly(over as Partial<AssemblyStructure>, env))).toBe(height);
  });

  it.each([
    ['the height of the app within the copy cap', 2, 47],
    ['no height past the copy cap', 64, undefined],
  ])('gives nested rows %s', (_name, count, height) => {
    const array = { count, dx: 1, dy: 0 };
    let parts: AssemblyPartNode[] = [];
    for (let depth = 0; depth < 8; depth += 1) {
      parts = [post(`p${depth}`, { array, children: parts })];
    }
    expect(storedDesignHeight(assembly({ parts }))).toBe(height);
  });

  it.each([
    ['a parametric bin', bin.design, 3],
    ['the bare settings of an old app', params, 3],
    ['an imported model', { kind: 'importedMesh', structure: { heightUnits: 4 } }, 4],
    [
      'a tool rack',
      { kind: 'toolRack', envelope, structure: { kind: 'toolRack', finHeight: 40 } },
      undefined,
    ],
  ])('reads %s as before', (_name, design, height) => {
    expect(storedDesignHeight(design)).toBe(height);
  });

  it.each([
    ['no structure', { kind: 'assembly', envelope }],
    ['no floor', assembly({ base: {} as AssemblyStructure['base'] })],
    ['a part that is no object', assembly({ parts: [null] as unknown as AssemblyPartNode[] })],
    [
      'a part with no settings',
      assembly({ parts: [{ type: 'post' }] as unknown as AssemblyPartNode[] }),
    ],
    ['no envelope', assembly({}, null)],
    ['a height unit of 0', assembly({}, { ...envelope, heightUnitMm: 0 })],
    ['a width that is text', assembly({}, { ...envelope, width: '4' })],
    ['no design at all', null],
  ])('gives no height for %s', (_name, design) => {
    expect(storedDesignHeight(design)).toBeUndefined();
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

  it('leaves out the slot width and depth that no build uses, and keeps them in the design', () => {
    const slotConfig = { x: { enabled: true, pitch: 20 }, layout: 'even', width: 2, depth: 1 };
    const design = { params: { ...params, slotConfig } };
    const output = readStoredDesign({ id: 'slots', modifiedAt: DAY, design });
    expect(output.data?.design?.settings).toEqual({
      ...params,
      slotConfig: { x: { enabled: true, pitch: 20 }, layout: 'even' },
    });
    expect(design.params.slotConfig).toEqual({ ...slotConfig, width: 2, depth: 1 });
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
