import { describe, expect, it } from 'vitest';
import { layoutRevision } from '@/core/cqrs/changeSet';
import { isOk } from '@/core/result';
import type { McpProposeChangesInput } from '../contract/proposals';
import { prepareLayoutProposal } from './layoutProposal';
import { asLoaded } from './storedLayouts';
import type { StoredLayout } from './storedLayouts';

const LAYOUT = {
  version: '1.0',
  name: 'Bench drawer',
  drawer: { width: 4, depth: 3, height: 6 },
  gridUnitMm: 42,
  heightUnitMm: 7,
  printBedSize: 256,
  layers: [{ id: 'layer-1', name: 'Layer 1', height: 3 }],
  categories: [{ id: 'cat-1', name: 'Coral', color: '#ff0000' }],
  bins: [
    {
      id: 'b1',
      layerId: 'layer-1',
      x: 0,
      y: 0,
      width: 2,
      depth: 1,
      height: 3,
      label: 'Screws',
      category: 'cat-1',
      notes: '',
    },
  ],
};
const stored: StoredLayout = { id: 'aaaaaaaaaaaa', modifiedAt: 5, layout: LAYOUT };

const input = (ops: McpProposeChangesInput['ops']): McpProposeChangesInput => ({
  layoutId: stored.id,
  summary: 'Add a bin for nuts',
  ops,
});
const addBin = (x: number, ref = 'nuts'): McpProposeChangesInput['ops'][number] => ({
  op: 'addBin',
  ref,
  layer: { id: 'layer-1' },
  x,
  y: 0,
  width: 1,
  depth: 1,
  height: 3,
  label: 'Nuts',
});

describe('prepareLayoutProposal', () => {
  it('makes a change set for the saved layout, with its id and the revision of the layout as loaded', () => {
    const prepared = prepareLayoutProposal(stored, input([addBin(2)]));
    if (!isOk(prepared)) throw new Error(prepared.error);
    expect(prepared.value).toMatchObject({
      name: 'Bench drawer',
      bins: 2,
      changeSet: {
        v: 1,
        layoutId: 'aaaaaaaaaaaa',
        baseRev: layoutRevision(asLoaded(LAYOUT)),
        summary: 'Add a bin for nuts',
      },
    });
    expect(prepared.value.changeSet.ops).toHaveLength(1);
  });

  it('adds a layer at the app default height, with no device setting at hand', () => {
    const prepared = prepareLayoutProposal(stored, input([{ op: 'addLayer', ref: 'top' }]));
    expect(isOk(prepared)).toBe(true);
  });

  it('refuses a set that the app refuses, and names the change, counted from 1', () => {
    const prepared = prepareLayoutProposal(stored, input([addBin(2), addBin(0, 'b')]));
    expect(prepared).toMatchObject({ ok: false });
    if (isOk(prepared)) return;
    expect(prepared.error).toContain('change 2 (addBin)');
    expect(prepared.error).toContain('Nothing was sent');
  });

  it('refuses an id that names nothing in the layout', () => {
    const prepared = prepareLayoutProposal(
      stored,
      input([{ op: 'deleteBin', bin: { id: 'nope' } }])
    );
    expect(isOk(prepared)).toBe(false);
  });

  it.each([
    ['no layout', null],
    ['a blob that is no layout', { ...stored, layout: 'x' }],
    ['a layout past the limits', { ...stored, layout: { ...LAYOUT, drawer: { width: 9e9 } } }],
  ])('refuses %s', (_name, value) => {
    expect(isOk(prepareLayoutProposal(value, input([addBin(2)])))).toBe(false);
  });
});
