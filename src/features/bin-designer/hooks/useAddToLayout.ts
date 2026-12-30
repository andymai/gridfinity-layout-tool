import { useCallback, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { STAGING_ID } from '@/core/constants';
import { isOk } from '@/core/result';
import { useLayoutStore } from '@/core/store/layout';
import { useLibraryStore } from '@/core/store/library';
import { useSelectionStore } from '@/core/store/selection';
import { useToastStore } from '@/core/store/toast';
import { designId } from '@/core/types';
import type { LayoutEntry, LayoutId } from '@/core/types';
import { useTranslation } from '@/i18n';
import { useDesignerRouting } from '@/shared/hooks/useDesignerRouting';
import { useLayoutSwitcher } from '@/shared/hooks/useLayoutSwitcher';
import { shownEditTime } from '@/shared/utils/editStamp';
import { loadDesign, updateDesignName } from '../storage/DesignerStorage';
import { renameRegistryEntry } from '../store/customBinRegistry';
import { useDesignerStore } from '../store/designer';
import { isDesignPreviewActive } from '../store/designPreview';
import { isLayoutPlaceableDesign } from '../utils/designKind';
import { saveFirstDesign } from '../utils/saveFirstDesign';
import { settleDesignSaves } from './designSaveGate';
import { navigateToPlaceInLayout } from './usePlaceBinInLayout';

const OTHER_LAYOUTS = 8;
/** The names a design gets before anyone names it. */
const DEFAULT_NAMES: ReadonlySet<string> = new Set(['Untitled Bin', 'Untitled']);

export type AddTarget =
  | { readonly kind: 'open' }
  | { readonly kind: 'layout'; readonly id: LayoutId }
  | { readonly kind: 'new' };

export interface AddToLayout {
  /** A tool rack cannot stand in a layout. */
  readonly placeable: boolean;
  /** The design has no record, or still its default name, so it gets a name before it goes. */
  readonly needsName: boolean;
  readonly suggestedName: string;
  readonly busy: boolean;
  readonly layoutName: string;
  /** Bins on the open layout's grid that link to the open design. */
  readonly inLayout: number;
  /** The most recent other layouts, newest first. */
  readonly otherLayouts: readonly LayoutEntry[];
  readonly add: (target: AddTarget, name?: string) => Promise<void>;
  readonly show: () => void;
}

export function useAddToLayout(): AddToLayout {
  const t = useTranslation();
  const { switchLayout, createNewLayout } = useLayoutSwitcher();
  const { navigateToPlanner } = useDesignerRouting();
  const { currentDesignId, itemKind, designName, width, depth } = useDesignerStore(
    useShallow((s) => ({
      currentDesignId: s.currentDesignId,
      itemKind: s.itemKind,
      designName: s.designName,
      // Other kinds keep their size in the envelope; params still hold the last bin's.
      width: s.itemKind === 'bin' || !s.envelope ? s.params.width : s.envelope.width,
      depth: s.itemKind === 'bin' || !s.envelope ? s.params.depth : s.envelope.depth,
    }))
  );
  const { bins, layoutName, activeLayoutId } = useLayoutStore(
    useShallow((s) => ({
      bins: s.layout.bins,
      layoutName: s.layout.name,
      activeLayoutId: s.activeLayoutId,
    }))
  );
  const entries = useLibraryStore((s) => s.library.entries);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);

  const linked = useMemo(
    () =>
      currentDesignId === null
        ? []
        : bins.filter((b) => b.linkedDesignId === currentDesignId && b.layerId !== STAGING_ID),
    [bins, currentDesignId]
  );
  const otherLayouts = useMemo(
    () =>
      entries
        .filter((e) => e.id !== activeLayoutId)
        .sort((a, b) => shownEditTime(b) - shownEditTime(a))
        .slice(0, OTHER_LAYOUTS),
    [entries, activeLayoutId]
  );

  const add = useCallback(
    async (target: AddTarget, name?: string) => {
      if (running.current) return;
      const toast = useToastStore.getState().addToast;
      if (isDesignPreviewActive()) {
        toast(t('binDesigner.preview.applyOrDiscardFirst'), 'info');
        return;
      }
      running.current = true;
      setBusy(true);
      const session = useDesignerStore.getState().designSession;
      // The header stays live during each wait, so another design can open.
      const moved = (): boolean => useDesignerStore.getState().designSession !== session;
      try {
        const saved = await settleDesignSaves();
        if (moved()) return;
        if (!saved) {
          toast(t('header.saveFailed'), 'error');
          return;
        }
        const open = useDesignerStore.getState();
        let id = open.currentDesignId;
        // Only a bin is saved here: other kinds create their own record as they autosave.
        if (name !== undefined && (id !== null || open.itemKind === 'bin')) {
          const named =
            id === null
              ? await saveFirstDesign(name, t)
              : await updateDesignName(designId(id), name);
          if (!isOk(named)) {
            toast(t('header.saveFailed'), 'error');
            return;
          }
          id = named.value.id;
          renameRegistryEntry(named.value.id, named.value.name);
          if (moved()) return;
          useDesignerStore.getState().setDesignName(named.value.name);
        }
        if (id === null) {
          toast(t('binDesigner.addToLayout.failed'), 'error');
          return;
        }
        const loaded = await loadDesign(designId(id));
        if (moved()) return;
        if (!isOk(loaded) || !isLayoutPlaceableDesign(loaded.value)) {
          toast(t('binDesigner.addToLayout.failed'), 'error');
          return;
        }
        if (target.kind === 'layout' && !isOk(await switchLayout(target.id))) return;
        if (target.kind === 'new' && !isOk(await createNewLayout())) return;
        if (moved()) return;
        navigateToPlaceInLayout(loaded.value);
      } finally {
        running.current = false;
        setBusy(false);
      }
    },
    [t, switchLayout, createNewLayout]
  );

  const show = useCallback(() => {
    if (linked.length === 0) return;
    const selection = useSelectionStore.getState();
    const layer = linked.some((b) => b.layerId === selection.activeLayerId)
      ? selection.activeLayerId
      : linked[0].layerId;
    selection.setActiveLayer(layer);
    selection.setSelectedBins(linked.filter((b) => b.layerId === layer).map((b) => b.id));
    navigateToPlanner();
  }, [linked, navigateToPlanner]);

  return {
    placeable: itemKind !== 'toolRack',
    needsName: (itemKind === 'bin' && currentDesignId === null) || DEFAULT_NAMES.has(designName),
    suggestedName: DEFAULT_NAMES.has(designName)
      ? t('binDesigner.addToLayout.suggestedName', { width, depth })
      : designName,
    busy,
    layoutName,
    inLayout: linked.length,
    otherLayouts,
    add,
    show,
  };
}
