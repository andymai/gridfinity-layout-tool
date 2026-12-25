import { useEffect, useMemo } from 'react';
import type { RefObject } from 'react';
import { useShallow } from 'zustand/react/shallow';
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
import { trackBinTool } from '@/features/bin-designer/utils/binEvents';
import { offerShow, setPartHidden } from '@/features/bin-designer/utils/hidePart';
import { isLoosePart } from '@/features/bin-designer/utils/looseParts';
import { offerUndo } from '@/features/bin-designer/utils/offerUndo';
import { openParentDesign } from '@/features/bin-designer/utils/openParentDesign';
import type { PanelView } from '@/features/bin-designer/utils/partActions';
import { partControl, partRemoval } from '@/features/bin-designer/utils/partActions';
import { askedPartName, partName } from '@/features/bin-designer/utils/partName';
import { binParts } from '@/features/bin-designer/utils/partRegions';
import { useSettingsStore } from '@/core/store/settings';
import { useTranslation } from '@/i18n';
import { useAskAiEntry } from '@/shared/askAi/askAiEntry';
import type { PartBarHandle } from '@/shared/components/preview/parts/PartBar';
import { PartBar, PartBarButton } from '@/shared/components/preview/parts/PartBar';
import { PartNumbers } from '@/shared/components/preview/parts/PartNumbers';
import { useFeatureFlag } from '@/shared/hooks/useFeatureFlag';
import { useResponsive } from '@/shared/hooks/useResponsive';
import { binPartNumbers } from '@/features/bin-designer/components/PreviewCanvas/binPartNumbers';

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

export function PartToolbar({
  handle,
  away = false,
  viewCube = false,
}: {
  readonly handle: RefObject<PartBarHandle | null>;
  /** Something else has its room for now. The part stays selected. */
  readonly away?: boolean;
  /** The cube is in its corner, drawn by the 3D view and not part of the page. */
  readonly viewCube?: boolean;
}) {
  const t = useTranslation();
  const { selectedKey, params, designId, session, boardShows, board, bentoOpen } =
    useDisplayedDesigner(
      useShallow((s) => ({
        selectedKey: s.ui.selectedPartKey,
        params: s.params,
        designId: s.currentDesignId,
        session: s.designSession,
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
  const hasTraySettings = useFeatureFlag('sliding_tray');
  const variant = useVariantContext(designId);
  const editable = !variant.isVariant && !variant.isLoading;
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
    const { controlId, target } = partControl(selected, panelView(!isDesktop));
    jumpToDesignerControl(controlId, target, {
      focus: false,
      opensPanel: false,
      opensFolds: false,
      signal: waiting.signal,
    });
    return () => waiting.abort();
  }, [selectedKey, inWorkspace, onBoard, isDesktop, getDisplayed]);

  // The editor beside it has all of its controls, and the bar would cover the next pocket.
  if (!part || (onBoard && part.kind === 'cutout')) return null;

  // While the board of the lid or the raised shapes is open, the store edits cutouts there.
  const elsewhere = part.kind === 'cutout' && board !== 'bin';
  const remove = editable && !elsewhere ? partRemoval(part, params) : null;
  const inPanel = part.kind !== 'tray' || hasTraySettings;
  const canEdit = editable && !inWorkspace && inPanel;
  const onEdit = (): void => {
    if (part.kind === 'cutout' && isDesktop && params.style === 'solid') {
      selectOnBoard(part.ids, params);
      getDisplayed().setCutoutEditorOpen(true);
      return;
    }
    const { controlId, target } = partControl(part, panelView(!isDesktop));
    jumpToDesignerControl(controlId, target, { opensFolds: false });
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

  const { kind } = part;
  const onHide = isLoosePart(kind)
    ? (): void => {
        trackBinTool('hide_part');
        const store = getDisplayed();
        setPartHidden(store, kind, true);
        store.setSelectedPartKey(null);
        offerShow(kind, t('binDesigner.part.hidden', { name: label }), t('previewBar.show'));
      }
    : undefined;

  // The full-size editors have the sizes of the compartments on them.
  const numbers = editable && !inWorkspace ? binPartNumbers(part, params, getDisplayed, t) : [];

  const shared = { handle, label, away, viewCube, onHide };
  if (variant.isVariant) {
    return (
      <PartBar {...shared}>
        <span className="truncate px-1 text-label text-content-secondary">
          {t('binDesigner.variants.lockedHere', { name: variant.parentName })}
        </span>
        <PartBarButton onClick={() => void openParentDesign(variant.parentId)}>
          {t('binDesigner.variants.openParent')}
        </PartBarButton>
      </PartBar>
    );
  }
  return (
    <PartBar
      {...shared}
      onEdit={canEdit ? onEdit : undefined}
      onAsk={
        ask
          ? (text) => {
              trackBinTool('part_ask');
              ask({ way: 'part', text, send: true, part: { session, key: part.key } });
            }
          : undefined
      }
      asksAs={askedPartName(part, params, t)}
      onRemove={remove ? onRemove : undefined}
      numbers={numbers.length > 0 && <PartNumbers key={part.key} numbers={numbers} />}
    />
  );
}
