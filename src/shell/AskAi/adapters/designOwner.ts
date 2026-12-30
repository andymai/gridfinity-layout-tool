import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { registerChangeOwner } from '@/features/ask-ai/adapter';
import type { ChangeBuild, ChangeOwner } from '@/features/ask-ai/adapter';
import { useDesignerStore } from '@/features/bin-designer';
import { useDesignPreviewStore } from '@/features/bin-designer/store/designPreview';
import { stepUndone } from '@/shared/utils/stepUndone';
import { undos } from './designCallShared';
import type { DesignUndo } from '@/shell/AskAi/adapters/designCallShared';

const layoutOnTop = ({ layoutStep }: DesignUndo): boolean =>
  layoutStep !== null && useHistoryStore.getState().past.at(-1)?.step === layoutStep;

const layoutFollows = ({ layoutStep, wentBack, unlinks }: DesignUndo): boolean =>
  wentBack === true &&
  (unlinks !== true || stepUndone(layoutStep ?? undefined, useHistoryStore.getState()) === true);

const BUILD: Readonly<Record<string, ChangeBuild>> = {
  idle: 'building',
  generating: 'building',
  complete: 'built',
  error: 'failed',
};

/**
 * The owner of design changes for the Ask AI panel: the build of the preview
 * that a card shows, and the Undo of an Applied row, which shows while the
 * change is on top of the designer's history, in that design.
 */
export const designOwner: ChangeOwner = {
  subscribe(listener: () => void): () => void {
    const stops = [
      useDesignerStore.subscribe(listener),
      useHistoryStore.subscribe(listener),
      useDesignPreviewStore.subscribe(listener),
    ];
    return () => {
      for (const stop of stops) stop();
    };
  },
  build(): ChangeBuild | null {
    const session = useDesignPreviewStore.getState().session;
    if (session?.phase !== 'open') return null;
    return BUILD[session.generation.status] ?? 'building';
  },
  buildError(): string | null {
    const session = useDesignPreviewStore.getState().session;
    return session?.phase === 'open' ? session.error : null;
  },
  canUndo(callId: string): boolean {
    const record = undos.get(callId);
    if (record === undefined) return false;
    const state = useDesignerStore.getState();
    return (
      (record.designId === null || state.currentDesignId === record.designId) &&
      record.step !== undefined &&
      state.history.past.at(-1)?.step === record.step &&
      (record.layoutStep === null || layoutOnTop(record) || layoutFollows(record))
    );
  },
  undone(callId: string): boolean | null {
    return stepUndone(undos.get(callId)?.step, useDesignerStore.getState().history);
  },
  undo(callId: string): boolean {
    const record = undos.get(callId);
    if (record === undefined || !designOwner.canUndo(callId)) return false;
    useDesignerStore.getState().undo();
    // The linked bins resized in the same Apply, so they go back with it.
    if (layoutOnTop(record)) useHistoryStore.getState().undo();
    return true;
  },
};

useDesignerStore.subscribe(({ history }, before) => {
  if (history.future === before.history.future) return;
  for (const [callId, record] of undos) {
    if (stepUndone(record.step, history) === true) undos.set(callId, { ...record, wentBack: true });
  }
});

registerChangeOwner('design', designOwner);
