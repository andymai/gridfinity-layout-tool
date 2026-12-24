import { useToastStore } from '@/core/store/toast';

const SHOWN_MS = 8000;

interface UndoOffer {
  readonly message: string;
  readonly undoLabel: string;
  readonly undo: () => void;
  /** A new offer takes the place of the one before it with the same key. */
  readonly key: string;
  /** Calls `then` once Undo would take back something else, until the returned stop. */
  readonly onNextEdit: (then: () => void) => () => void;
}

/** Says what a click just did, with a way back for as long as it is the last edit. */
export function offerUndo({ message, undoLabel, undo, key, onNextEdit }: UndoOffer): void {
  const stop = onNextEdit(() => {
    stop();
    const { toasts, removeToast } = useToastStore.getState();
    const shown = toasts.find((toast) => toast.key === key);
    if (shown) removeToast(shown.id);
  });
  useToastStore.getState().addToast({
    ...{ message, key },
    type: 'info',
    duration: SHOWN_MS,
    action: { label: undoLabel, onClick: undo },
  });
}
