import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { useLayoutStore } from '@/core/store/layout';
import type { Layout } from '@/core/types';
import { mm } from '@/core/types';
import { revealControl } from '@/design-system/showMe';
import { trackViewToolUsed } from '@/shared/analytics/posthog/editorEvents';
import type { JumpOptions } from '@/shared/help/helpJumpDispatcher';
import { HELP_TARGET_ATTR, jumpToHelpTarget } from '@/shared/help/helpJumpDispatcher';
import { offerUndo } from '@/shared/utils/offerUndo';
import type { PlatePart } from '../../utils/plateParts';
import { PADDING } from '../../utils/plateParts';
import { finishBaseplateParamsDrag, updateBaseplateParams } from '../BaseplatePanel/panelState';
import { PLATE_CONTROL, paddingControl, sizeControl } from '../BaseplatePanel/plateControls';
import { roundMm } from '../PaddingStepper/constants';

export const isSynced = ({ layout }: { readonly layout: Layout }): boolean =>
  layout.baseplateParams?.syncWithLayout !== false;

function controlOf(part: PlatePart): string {
  if (part.kind === 'padding') return paddingControl(part.side);
  if (part.kind === 'piece') return PLATE_CONTROL.pieces;
  return sizeControl(useLayoutStore.getState().layout.baseplateParams ?? DEFAULT_BASEPLATE_PARAMS);
}

export function showPlateControl(controlId: string, options: JumpOptions): void {
  const control = document.querySelector(`[${HELP_TARGET_ATTR}="${CSS.escape(controlId)}"]`);
  // Behind the rail of its panel it is hidden, and to reveal it brings the panel back.
  const opens = options.opensPanel !== false || !control?.closest('[hidden]');
  if (control && opens) revealControl(control);
  void jumpToHelpTarget({ surface: 'baseplate', controlId }, options);
}

export function showPlateSettings(part: PlatePart, options: JumpOptions): void {
  showPlateControl(controlOf(part), options);
}

type PaddingPart = Extract<PlatePart, { kind: 'padding' }>;

export function setPadding({ side }: PaddingPart, typed: number): void {
  trackViewToolUsed('baseplate', 'part_number');
  updateBaseplateParams({ [PADDING[side]]: mm(roundMm(typed)), paddingAnchor: 'custom' });
}

export function removePadding({ side }: PaddingPart, message: string, undoLabel: string): void {
  updateBaseplateParams({ [PADDING[side]]: mm(0), paddingAnchor: 'custom' });
  offerPlateUndo(message, undoLabel);
}

export function offerPlateUndo(message: string, undoLabel: string): void {
  const { past } = useHistoryStore.getState();
  const { baseplateParams } = useLayoutStore.getState().layout;
  offerUndo({
    ...{ message, undoLabel },
    key: 'plate-part-removed',
    undo: () => {
      finishBaseplateParamsDrag();
      useHistoryStore.getState().undo();
    },
    onNextEdit: (then) => {
      const stops = [
        useHistoryStore.subscribe((now) => {
          if (now.past !== past) then();
        }),
        // A slider changes the plate long before it adds a step.
        useLayoutStore.subscribe(({ layout }) => {
          if (layout.baseplateParams !== baseplateParams) then();
        }),
      ];
      return () => stops.forEach((stop) => stop());
    },
  });
}
