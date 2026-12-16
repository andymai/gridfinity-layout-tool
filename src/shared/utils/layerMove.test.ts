import { describe, expect, it } from 'vitest';
import { STAGING_ID } from '@/core/constants';
import { binId, gridUnits, heightUnits, layerId } from '@/core/types';
import type { Bin } from '@/core/types';
import { createTestBin, createTestKnifePair, createTestLayout } from '@/test/testUtils';
import { planLayerMove } from './layerMove';

const L1 = layerId('layer1');
const L2 = layerId('layer2');

function plan(bins: readonly Bin[], ids: readonly string[]) {
  const layout = createTestLayout({
    layers: [
      { id: L1, name: 'Layer 1', height: heightUnits(3) },
      { id: L2, name: 'Layer 2', height: heightUnits(3) },
    ],
    bins: [...bins],
  });
  const { moving, blocked, reason } = planLayerMove(ids.map(binId), L2, layout);
  return { moving: moving.map((b) => b.id), blocked: blocked.map((b) => b.id), reason };
}

describe('planLayerMove', () => {
  it('brings the other half of a pair along', () => {
    expect(plan(createTestKnifePair(), ['rest'])).toEqual({
      moving: ['block', 'rest'],
      blocked: [],
      reason: undefined,
    });
  });

  it('holds back both halves of a pair when one is blocked, and no other bin', () => {
    const other = createTestBin({ id: binId('other'), x: gridUnits(5) });
    const above = createTestBin({
      id: binId('above'),
      layerId: L2,
      x: gridUnits(2),
      y: gridUnits(2),
    });
    expect(plan([...createTestKnifePair(), other, above], ['block', 'other'])).toEqual({
      moving: ['other'],
      blocked: ['block', 'rest'],
      reason: 'collision',
    });
  });

  it('leaves a half in the stash where it is', () => {
    const [block, rest] = createTestKnifePair();
    const stashed = { ...rest, layerId: STAGING_ID };
    expect(plan([block, stashed], ['block'])).toMatchObject({ moving: ['block'], blocked: [] });
    expect(plan([block, stashed], ['rest'])).toMatchObject({ moving: [], blocked: [] });
  });

  it('checks each bin against those that moved before it', () => {
    const tall = createTestLayout().layers[0];
    const a = createTestBin({ id: binId('a') });
    const b = createTestBin({ id: binId('b'), layerId: layerId('layer3') });
    const layout = createTestLayout({
      layers: [tall, { ...tall, id: L2 }, { ...tall, id: layerId('layer3') }],
      bins: [a, b],
    });
    const { moving, blocked } = planLayerMove([a.id, b.id], L2, layout);
    expect(moving.map((bin) => bin.id)).toEqual(['a']);
    expect(blocked.map((bin) => bin.id)).toEqual(['b']);
  });
});
