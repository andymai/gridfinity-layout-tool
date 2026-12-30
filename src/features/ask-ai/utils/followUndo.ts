import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { changeOwnerOf } from '@/features/ask-ai/adapter';
import type { ChangeOwner } from '@/features/ask-ai/adapter';
import { undoStepOf, useAskAiDecisions } from '@/features/ask-ai/store/askAiDecisions';
import { stepUndone } from '@/shared/utils/stepUndone';

const watched = new Set<ChangeOwner>();

function followUndo(): void {
  const { decisions, setUndone } = useAskAiDecisions.getState();
  for (const [callId, { tool }] of Object.entries(decisions)) {
    const owner = tool === undefined ? undefined : changeOwnerOf(tool);
    if (owner?.undone !== undefined && !watched.has(owner)) {
      watched.add(owner);
      owner.subscribe(followUndo);
    }
    const undone =
      tool === undefined
        ? stepUndone(undoStepOf(callId), useHistoryStore.getState())
        : owner?.undone?.(callId);
    if (typeof undone === 'boolean') setUndone(callId, undone);
  }
}

useAskAiDecisions.subscribe(followUndo);
useHistoryStore.subscribe(followUndo);
