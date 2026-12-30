import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { registerChangeOwner } from '@/features/ask-ai/adapter';
import type { ChangeBuild, ChangeOwner } from '@/features/ask-ai/adapter';
import { useDesignerStore } from '@/features/bin-designer';
import { useDesignPreviewStore } from '@/features/bin-designer/store/designPreview';
import { undos } from './designCallShared';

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
    // One Undo reverts both steps, so both must still be the last of their histories.
    return (
      (record.designId === null || state.currentDesignId === record.designId) &&
      state.history.past.at(-1)?.params === record.paramsBefore &&
      (record.layoutStep === null ||
        useHistoryStore.getState().past.at(-1)?.step === record.layoutStep)
    );
  },
  undo(callId: string): boolean {
    const record = undos.get(callId);
    if (record === undefined || !designOwner.canUndo(callId)) return false;
    useDesignerStore.getState().undo();
    // The linked bins resized in the same Apply, so they go back with it.
    if (record.layoutStep !== null) useHistoryStore.getState().undo();
    return true;
  },
};

registerChangeOwner('design', designOwner);
