import { useDesignerStore } from '@/features/bin-designer/store';
import { offerUndo as offer } from '@/shared/utils/offerUndo';

/** Says what a click just did to the bin, with a way back. */
export function offerUndo(message: string, undoLabel: string): void {
  const after = useDesignerStore.getState();
  offer({
    ...{ message, undoLabel },
    key: 'designer-part-removed',
    undo: () => useDesignerStore.getState().undo(),
    // An open color picker adds a step to take back before it changes the design.
    onNextEdit: (then) =>
      useDesignerStore.subscribe(({ params, history }) => {
        if (params !== after.params || history.past !== after.history.past) then();
      }),
  });
}
