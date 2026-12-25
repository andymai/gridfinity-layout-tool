import { useDesignerStore } from '@/features/bin-designer/store';
import type { HideablePart } from '@/features/bin-designer/types';
import type { DesignerState } from '@/features/bin-designer/types/designerState';
import { offerUndo } from '@/shared/utils/offerUndo';

type Hiding = Pick<DesignerState, 'ui' | 'setHiddenParts'>;

export function setPartHidden(
  { ui, setHiddenParts }: Hiding,
  part: HideablePart,
  hidden: boolean
): void {
  const others = ui.hiddenParts.filter((other) => other !== part);
  setHiddenParts(hidden ? [...others, part] : others);
}

/** Says what a click just took out of the view, with a way back while it is the last. */
export function offerShow(part: HideablePart, message: string, showLabel: string): void {
  const after = useDesignerStore.getState().ui.hiddenParts;
  offerUndo({
    message,
    undoLabel: showLabel,
    key: 'designer-part-hidden',
    undo: () => setPartHidden(useDesignerStore.getState(), part, false),
    onNextEdit: (then) =>
      useDesignerStore.subscribe(({ ui }) => {
        if (ui.hiddenParts !== after) then();
      }),
  });
}
