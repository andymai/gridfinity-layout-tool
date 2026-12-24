import { useToastStore } from '@/core/store';
import { useDesignerStore } from '@/features/bin-designer/store';

const KEY = 'designer-part-removed';
const SHOWN_MS = 8000;

/** Says what a click just did, with a way back for as long as it is the last edit. */
export function offerUndo(message: string, undoLabel: string): void {
  const after = useDesignerStore.getState();
  const dismiss = (): void => {
    const { toasts, removeToast } = useToastStore.getState();
    const shown = toasts.find(({ key }) => key === KEY);
    if (shown) removeToast(shown.id);
  };
  // An open color picker adds a step to take back before it changes the design.
  const stop = useDesignerStore.subscribe(({ params, history }) => {
    if (params === after.params && history.past === after.history.past) return;
    stop();
    dismiss();
  });
  useToastStore.getState().addToast({
    message,
    type: 'info',
    duration: SHOWN_MS,
    key: KEY,
    action: { label: undoLabel, onClick: () => useDesignerStore.getState().undo() },
  });
}
