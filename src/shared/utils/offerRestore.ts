import { isErr } from '@/core/result';
import type { LayoutLibraryLimitError, Result, StorageError } from '@/core/result';
import { useToastStore } from '@/core/store/toast';
import { getStaticTranslation } from '@/i18n';

const SHOWN_MS = 10_000;

type Restore = () => Promise<Result<unknown, StorageError | LayoutLibraryLimitError>>;

/**
 * Says that items were deleted, with an Undo that runs their `restores`, the last delete first.
 * The items that do not come back get another Undo, because only these calls still hold them.
 */
export function offerRestore(message: string, restores: readonly Restore[]): void {
  const offer = (text: string, type: 'success' | 'error', due: readonly Restore[]): void => {
    const undo = async (): Promise<void> => {
      const left: Restore[] = [];
      let reason = getStaticTranslation('askAi.delete.undoFailed');
      for (const restore of due) {
        const back = await restore();
        if (!isErr(back)) continue;
        left.push(restore);
        if (back.error.code === 'LAYOUT_LIBRARY_LIMIT') {
          reason = getStaticTranslation('toast.layoutLimitReached', { max: back.error.maxCount });
        }
      }
      if (left.length > 0) offer(reason, 'error', left);
    };
    useToastStore.getState().addToast({
      message: text,
      type,
      duration: SHOWN_MS,
      holdsOnlyCopy: true,
      action: { label: getStaticTranslation('common.undo'), onClick: undo },
    });
  };
  offer(message, 'success', [...restores].reverse());
}
