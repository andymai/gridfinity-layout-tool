import { beforeEach, describe, expect, it } from 'vitest';
import type { PreparedCall } from '@/agent/client/session';
import { useAskAiDecisions } from '../store/askAiDecisions';
import { cardParts, changesAnswer } from './requestCard';

const design = (extra: object = {}, call: Partial<PreparedCall> = {}): PreparedCall => ({
  id: 'toolu_d',
  kind: 'change',
  title: 'Make it taller',
  preview: null,
  data: { tool: 'design', input: {}, target: 'open', changes: [], ...extra },
  unavailable: false,
  ...call,
});
const read: PreparedCall = {
  id: 'toolu_r',
  title: 'Your design',
  preview: '{}',
  data: {},
  unavailable: false,
};
const layout: PreparedCall = { ...design(), data: { input: {}, layoutId: 'desk' } };

beforeEach(() => useAskAiDecisions.setState({ decisions: {} }));

describe('cardParts', () => {
  it('takes a design change in the bin designer only', () => {
    expect(cardParts([design()], 'designer', 'desk')).toMatchObject({
      change: 'ok',
      changeTool: 'designer',
      inTool: true,
      applicable: true,
      intoOpen: false,
      readable: false,
    });
    expect(cardParts([design()], 'layout', 'desk')).toMatchObject({
      inTool: false,
      applicable: false,
    });
  });

  it('takes a layout change on its own layout only', () => {
    expect(cardParts([layout], 'layout', 'desk').applicable).toBe(true);
    expect(cardParts([layout], 'layout', 'other').applicable).toBe(false);
  });

  it('names the second way of a new design, and a change that cannot go', () => {
    expect(cardParts([design({ into: {} })], 'designer', null).intoOpen).toBe(true);
    const blocked = cardParts([design({ into: {} }, { unavailable: true })], 'designer', null);
    expect(blocked).toMatchObject({ change: 'blocked', applicable: false, intoOpen: false });
  });

  it('leaves out what the app answered at once', () => {
    const settled = design({}, { settled: { outcome: 'refused' } });
    expect(cardParts([{ ...read, outdated: true }, settled], 'designer', null)).toMatchObject({
      reads: [],
      changes: [],
      change: 'none',
      readable: false,
    });
  });
});

describe('changesAnswer', () => {
  it('leaves the row of a no at once, and none for a yes', () => {
    const parts = cardParts([design()], 'designer', null);
    expect(changesAnswer(parts, false, true)).toEqual({ changes: true });
    expect(changesAnswer(parts, false, 'alternative')).toEqual({ changes: 'alternative' });
    expect(useAskAiDecisions.getState().decisions).toEqual({});
    expect(changesAnswer(parts, false, false)).toEqual({ changes: false });
    expect(useAskAiDecisions.getState().decisions).toEqual({
      toolu_d: { outcome: 'declined', summary: 'Make it taller' },
    });
  });

  it('shares the reads of the card only with a yes to them', () => {
    const parts = cardParts([read, design()], 'designer', null);
    expect(changesAnswer(parts, false, true)).toEqual({ reads: false, changes: true });
    expect(changesAnswer(parts, true, true)).toEqual({ reads: true, changes: true });
  });
});
