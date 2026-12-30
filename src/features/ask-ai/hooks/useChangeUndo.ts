import { useCallback, useSyncExternalStore } from 'react';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { useCollabMode } from '@/shared/hooks/useCollabMode';
import { changeOwnerOf } from '../adapter';
import { undoStepOf, useAskAiDecisions } from '@/features/ask-ai/store/askAiDecisions';
import type { Decision } from '../store/askAiDecisions';
import type { AskAiMode } from '../utils/askAiMode';
import { changeUndone } from '../utils/changeOutcomes';
import '@/features/ask-ai/utils/followUndo';

const noop = (): void => undefined;

export interface ChangeUndo {
  /** One Undo would take back exactly this change. */
  readonly onTop: boolean;
  /** Null when there is none to offer, also in a shared live room. */
  readonly undo: (() => void) | null;
}

/** The Undo of an applied change, for as long as the change is the last step in the tool on screen. */
export function useChangeUndo(
  callId: string,
  decision: Pick<Decision, 'tool' | 'created' | 'undone'> | undefined,
  toolMode: AskAiMode | null
): ChangeUndo {
  const step = undoStepOf(callId);
  const layoutOnTop = useHistoryStore((s) => step !== undefined && s.past.at(-1)?.step === step);
  // A design change is on top of the designer's own history, in that design;
  // an appearance change, while the settings still hold what it wrote.
  const tool = decision?.tool;
  const owner = tool === undefined ? undefined : changeOwnerOf(tool);
  const subscribe = useCallback(
    (listener: () => void) => owner?.subscribe(listener) ?? noop,
    [owner]
  );
  const ownerOnTop = useSyncExternalStore(subscribe, () => owner?.canUndo(callId) ?? false);
  const own = tool === 'appearance' || tool === 'delete';
  const lastStep =
    tool === 'design'
      ? ownerOnTop && toolMode === 'designer' && decision?.created !== true
      : own || tool === 'rename'
        ? ownerOnTop
        : layoutOnTop;
  const onTop = lastStep && decision?.undone !== true;
  // In a shared live room a restore can drop the others' edits, which skip the
  // command bus, so there is no Undo there. Settings and deleted items are not in the room.
  const { isCollaborative } = useCollabMode();
  const undo = (): void => {
    if (!owner) {
      useHistoryStore.getState().undo();
      return;
    }
    void Promise.resolve(owner.undo(callId)).then((undone) => {
      if (!undone) return;
      changeUndone(callId);
      useAskAiDecisions.getState().setUndone(callId, owner.undone?.(callId) ?? true);
    });
  };
  return { onTop, undo: onTop && (own || !isCollaborative) ? undo : null };
}
