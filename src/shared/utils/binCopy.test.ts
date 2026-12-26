import { describe, it, expect } from 'vitest';
import { binId, designId, gridUnits } from '@/core/types';
import type { Bin } from '@/core/types';
import { createTestBin } from '@/test/testUtils';
import { binCopyFields, copiesTogether, copySources } from './binCopy';

const block = createTestBin({
  id: binId('block'),
  linkedDesignId: designId('knives'),
  pairId: 'pair',
  pairRole: 'block',
});
const rest = createTestBin({
  id: binId('rest'),
  x: gridUnits(4),
  linkedDesignId: designId('knives'),
  pairId: 'pair',
  pairRole: 'rest',
});

describe('binCopyFields', () => {
  it('keeps every field that belongs to the part', () => {
    const source: Bin = createTestBin({
      label: 'Pens',
      linkedDesignId: designId('d1'),
      halfTurned: true,
      slant: { angleDeg: 30, side: 'back' },
      extendToMargin: true,
      items: [],
    });
    const { id: _id, ...fields } = source;
    expect(binCopyFields({ ...source, locked: true })).toEqual(fields);
  });

  it('leaves the printed mark behind, since the copy is not printed yet', () => {
    expect(binCopyFields(createTestBin({ printed: true }))).not.toHaveProperty('printed');
  });

  it('leaves the design off a lone handle rest, which would read as a block', () => {
    expect(binCopyFields(block)).toMatchObject({ linkedDesignId: 'knives' });
    const copy = binCopyFields(rest);
    expect(copy.linkedDesignId).toBeUndefined();
    expect(copy).not.toHaveProperty('pairId');
    expect(copy).not.toHaveProperty('pairRole');
  });
});

describe('copiesTogether', () => {
  it('makes a new pair of both halves', () => {
    const [blockCopy, restCopy] = copiesTogether([block, rest]);
    expect(blockCopy).toMatchObject({ linkedDesignId: 'knives', pairRole: 'block' });
    expect(restCopy).toMatchObject({ linkedDesignId: 'knives', pairRole: 'rest' });
    expect(blockCopy.pairId).toBe(restCopy.pairId);
    expect(blockCopy.pairId).not.toBe('pair');
  });

  it('pairs no half that goes down alone', () => {
    expect(copiesTogether([block])[0].pairId).toBeUndefined();
  });

  it('drops an overhang that was computed for the place of the original', () => {
    const overhang = { left: 3, right: 0, front: 0, back: 0 };
    expect(copiesTogether([createTestBin({ overhang })])[0].overhang).toBeUndefined();
  });
});

describe('copySources', () => {
  it('takes the block for its rest, once', () => {
    const other = createTestBin({ id: binId('other') });
    const bins = [block, rest, other];
    expect(copySources([rest.id], bins)).toEqual(['block']);
    expect(copySources([rest.id, other.id, block.id], bins)).toEqual(['block', 'other']);
  });

  it('keeps a rest that has no block', () => {
    expect(copySources([rest.id], [rest])).toEqual(['rest']);
  });
});
