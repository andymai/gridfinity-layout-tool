import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef } from 'react';
import type { RefObject } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { Button } from '@/design-system';
import { PencilIcon, TrashIcon } from '@/design-system/Icon';
import { useVariantContext } from '@/features/bin-designer/hooks/useVariantContext';
import { jumpToDesignerControl } from '@/features/bin-designer/settingsManifest';
import {
  useDisplayedDesigner,
  useGetDisplayed,
} from '@/features/bin-designer/store/displayedDesign';
import type { BinParams } from '@/features/bin-designer/types';
import { isSlideLid } from '@/features/bin-designer/types';
import { parentGroups, unitSelectionIds } from '@/features/bin-designer/utils/cutoutHierarchy';
import { useCutoutSelection } from '@/features/bin-designer/store/cutoutSelection';
import { cutoutEditorShows } from '@/features/bin-designer/utils/cutoutEditorShows';
import { offerUndo } from '@/features/bin-designer/utils/offerUndo';
import { openParentDesign } from '@/features/bin-designer/utils/openParentDesign';
import type { PanelView } from '@/features/bin-designer/utils/partActions';
import { partControl, partRemoval } from '@/features/bin-designer/utils/partActions';
import { partName } from '@/features/bin-designer/utils/partName';
import { binParts } from '@/features/bin-designer/utils/partRegions';
import type { ScreenRect } from '@/features/bin-designer/utils/placeBeside';
import { placeBeside } from '@/features/bin-designer/utils/placeBeside';
import { useSettingsStore } from '@/core/store/settings';
import { useTranslation } from '@/i18n';
import { viewCubeRoom } from '@/shared/components/preview/ViewCube/viewCubePlace';
import { useAskAiEntry } from '@/shared/askAi/askAiEntry';
import { AskAiIcon } from '@/shared/components/preview/bars/AskAiIcon';
import { useResponsive } from '@/shared/hooks/useResponsive';

/** In px from the top of the view to where the toolbar can begin, under the bar there. */
function topOf(view: HTMLElement): number | undefined {
  const bar = view.querySelector('[data-at-top]')?.getBoundingClientRect();
  return bar?.height ? bar.bottom - view.getBoundingClientRect().top + 8 : undefined;
}

/** What stands at the bottom of the view carries the attribute, and the toolbar stays clear of it. */
function atBottomOf(view: HTMLElement): readonly ScreenRect[] {
  const { left, top } = view.getBoundingClientRect();
  return [...view.querySelectorAll('[data-at-bottom]')]
    .map((el) => el.getBoundingClientRect())
    .filter((box) => box.width > 0)
    .map((box) => ({
      left: box.left - left,
      right: box.right - left,
      top: box.top - top,
      bottom: box.bottom - top,
    }));
}

const panelView = (listsCutouts: boolean): PanelView => ({
  wallCutoutsLinked: useSettingsStore.getState().settings.wallCutoutsLinked,
  listsCutouts,
});

/** Selects them in the cutout editor, inside the groups that they are in. */
function selectOnBoard(ids: readonly string[], { cutouts }: BinParams): void {
  const first = cutouts.find(({ id }) => id === ids[0]);
  if (!first) return;
  const context = parentGroups(first);
  const all = unitSelectionIds(cutouts, first, context);
  useCutoutSelection.getState().requestSelection([...all], context);
}

export interface PartToolbarHandle {
  readonly moveTo: (place: ScreenRect) => void;
}

const BUTTON =
  'h-7 gap-1.5 rounded-md px-2 text-label font-medium text-content-secondary pointer-coarse:min-h-[44px] pointer-coarse:px-3';

export function PartToolbar({
  handle,
  away = false,
  viewCube = false,
}: {
  readonly handle: RefObject<PartToolbarHandle | null>;
  /** Something else has its room for now. The part stays selected. */
  readonly away?: boolean;
  /** The cube is in its corner, drawn by the 3D view and not part of the page. */
  readonly viewCube?: boolean;
}) {
  const t = useTranslation();
  const { selectedKey, params, designId, boardShows, board, bentoOpen } = useDisplayedDesigner(
    useShallow((s) => ({
      selectedKey: s.ui.selectedPartKey,
      params: s.params,
      designId: s.currentDesignId,
      boardShows: cutoutEditorShows(s),
      board: s.ui.cutoutTarget,
      bentoOpen: s.ui.bentoWorkspaceOpen,
    }))
  );
  // The full-size editors take the place of the panel, and only a wide page has room for them.
  const { isDesktop } = useResponsive();
  const inWorkspace = isDesktop && (boardShows || bentoOpen);
  const getDisplayed = useGetDisplayed();
  const ask = useAskAiEntry((s) => s.ask);
  const variant = useVariantContext(designId);
  const editable = !variant.isVariant && !variant.isLoading;
  const bar = useRef<HTMLDivElement>(null);
  const lastPlace = useRef<ScreenRect | null>(null);

  const move = (place: ScreenRect): void => {
    lastPlace.current = place;
    const el = bar.current;
    const view = el?.parentElement;
    if (!el || !view) return;
    const own = { width: el.offsetWidth, height: el.offsetHeight };
    const size = { width: view.clientWidth, height: view.clientHeight };
    const taken = [...atBottomOf(view), ...(viewCube ? [viewCubeRoom(size)] : [])];
    const { x, y } = placeBeside(place, own, size, taken, topOf(view));
    el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    el.style.visibility = 'visible';
  };
  useImperativeHandle(handle, () => ({ moveTo: move }));
  // Its size follows its buttons and the language. A new one waits for the next frame.
  useLayoutEffect(() => {
    if (lastPlace.current && bar.current?.style.visibility === 'visible') move(lastPlace.current);
  });

  const part = useMemo(
    () => (selectedKey === null ? undefined : binParts(params).find((p) => p.key === selectedKey)),
    [selectedKey, params]
  );
  const label = part ? partName(part, params, t) : '';

  // Its settings come into view beside the model. The keyboard stays where it is.
  const onBoard = isDesktop && boardShows && board === 'bin';
  useEffect(() => {
    if (inWorkspace && !onBoard) return;
    const { params: now } = getDisplayed();
    const selected = binParts(now).find(({ key }) => key === selectedKey);
    if (!selected) return;
    if (onBoard) {
      if (selected.kind !== 'cutout') return;
      const { ids } = selected;
      selectOnBoard(ids, now);
      const isIn = (chosen: ReadonlySet<string>): boolean => ids.some((id) => chosen.has(id));
      return useCutoutSelection.subscribe((board, before) => {
        if (!isIn(before.selectedIds) || isIn(board.selectedIds)) return;
        // As the editor closes, it empties its selection.
        const store = getDisplayed();
        if (cutoutEditorShows(store)) store.setSelectedPartKey(null);
      });
    }
    const waiting = new AbortController();
    const { controlId, target } = partControl(selected, now, panelView(!isDesktop));
    jumpToDesignerControl(controlId, target, { focus: false, signal: waiting.signal });
    return () => waiting.abort();
  }, [selectedKey, inWorkspace, onBoard, isDesktop, getDisplayed]);

  // The editor beside it has all of its controls, and the bar would cover the next pocket.
  if (!part || (onBoard && part.kind === 'cutout')) return null;

  // While the board of the lid or the raised shapes is open, the store edits cutouts there.
  const elsewhere = part.kind === 'cutout' && board !== 'bin';
  const remove = editable && !elsewhere ? partRemoval(part, params) : null;
  const canEdit = editable && !inWorkspace;
  const onEdit = (): void => {
    if (part.kind === 'cutout' && isDesktop && params.style === 'solid') {
      selectOnBoard(part.ids, params);
      getDisplayed().setCutoutEditorOpen(true);
      return;
    }
    const { controlId, target } = partControl(part, params, panelView(!isDesktop));
    jumpToDesignerControl(controlId, target);
  };
  const onRemove = (): void => {
    if (!remove) return;
    const store = getDisplayed();
    const lidWaits = part.kind === 'lip' && params.lid.enabled && !isSlideLid(params.lid);
    remove(store);
    store.setSelectedPartKey(null);
    offerUndo(
      lidWaits
        ? t('binDesigner.cutoutEditor.lipOffPausesLid')
        : t('binDesigner.part.removed', { name: label }),
      t('common.undo')
    );
  };

  return (
    <div
      ref={bar}
      role="toolbar"
      hidden={away}
      aria-label={label}
      style={{ visibility: 'hidden' }}
      className="absolute left-0 top-0 z-30 flex w-max max-w-[calc(100%-1rem)] items-center gap-0.5 rounded-lg border border-stroke-subtle bg-surface-elevated p-1 shadow-lg"
    >
      <span className="truncate px-2 text-label font-semibold text-content">{label}</span>
      {variant.isVariant ? (
        <>
          <span className="truncate px-1 text-label text-content-secondary">
            {t('binDesigner.variants.lockedHere', { name: variant.parentName })}
          </span>
          <Button
            variant="ghost"
            size="sm"
            touchTarget={false}
            className={BUTTON}
            onClick={() => void openParentDesign(variant.parentId)}
          >
            {t('binDesigner.variants.openParent')}
          </Button>
        </>
      ) : (
        <>
          {(canEdit || ask || remove) && (
            <span aria-hidden="true" className="h-4 w-px bg-stroke-subtle" />
          )}
          {canEdit && (
            <Button
              variant="ghost"
              size="sm"
              touchTarget={false}
              className={BUTTON}
              leftIcon={<PencilIcon size="xs" />}
              onClick={onEdit}
            >
              {t('binDesigner.part.edit')}
            </Button>
          )}
          {ask && (
            <Button
              variant="ghost"
              size="sm"
              touchTarget={false}
              className={BUTTON}
              leftIcon={<AskAiIcon />}
              onClick={() => ask({ way: 'part', about: label })}
            >
              {t('askAi.title')}
            </Button>
          )}
          {remove && (
            <Button
              variant="ghost"
              size="sm"
              touchTarget={false}
              className={BUTTON}
              leftIcon={<TrashIcon size="xs" />}
              onClick={onRemove}
            >
              {t('binDesigner.part.remove')}
            </Button>
          )}
        </>
      )}
    </div>
  );
}
