import { beforeEach, describe, expect, it } from 'vitest';
import '@/core/cqrs';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { useAskAiDecisions } from '@/features/ask-ai/store/askAiDecisions';
import { createTestLayout, resetAllStores } from '@/test/testUtils';
import '@/features/ask-ai/utils/followUndo';

beforeEach(() => {
  resetAllStores();
  useHistoryStore.getState().clear();
  useAskAiDecisions.setState({ decisions: {} });
});

describe('followUndo', () => {
  it('marks a change that was taken back before its decision was stored', () => {
    const { push, undo } = useHistoryStore.getState();
    push(createTestLayout(), 'layout.applyChangeSet');
    const step = useHistoryStore.getState().past.at(-1);
    undo();
    const { record } = useAskAiDecisions.getState();
    record('toolu_early', { outcome: 'applied', summary: 'Add a bin' }, step);
    expect(useAskAiDecisions.getState().decisions.toolu_early.undone).toBe(true);
  });
});
