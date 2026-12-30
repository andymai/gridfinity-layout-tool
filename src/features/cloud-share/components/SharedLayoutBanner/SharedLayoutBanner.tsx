import { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useLayoutStore } from '@/core/store/layout';
import { useLibraryStore } from '@/core/store/library';
import { queueLibraryWrite } from '@/core/store/libraryWrites';
import { useSharedPreviewStore } from '@/core/store/sharedPreview';
import type { SharedPreviewData } from '@/core/store/sharedPreview';
import { useSelectionStore } from '@/core/store/selection';
import { useInteractionStore } from '@/core/store/interaction';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { useToastStore } from '@/core/store/toast';
import { createLayoutEntry, getCloudShareIdFromURL, initializeLayoutLibrary } from '@/core/storage';
import { isErr, isOk } from '@/core/result';
import { useResultToast } from '@/shared/hooks';
import { layoutId as toLayoutId } from '@/core/types';
import type { LayoutId } from '@/core/types';
import { ConfirmDialog } from '@/shared/components';
import { useCollabMode } from '@/shared/hooks/useCollabMode';
import { setLayoutURL } from '@/shared/utils/url';
import { Button } from '@/design-system';
import { useTranslation } from '@/i18n';
import { trackPlanLinkSaved } from '@/shared/analytics/posthog';
import { closePreviewLink, isSamePreview } from '@/features/cloud-share/utils/linkAtStart';
import { linkNoLipDesigns } from '@/features/cloud-share/utils/planNoLipDesigns';

/** The toasts of a phone start at the top of the screen, where this bar is. */
function keepToastsBelow(bar: HTMLDivElement | null): (() => void) | undefined {
  if (!bar || typeof ResizeObserver === 'undefined') return undefined;
  const { style } = document.documentElement;
  const observer = new ResizeObserver(() => {
    style.setProperty('--preview-bar', `${bar.getBoundingClientRect().bottom}px`);
  });
  observer.observe(bar);
  return () => {
    observer.disconnect();
    style.removeProperty('--preview-bar');
  };
}

function replaceShareInURL(preview: SharedPreviewData | null, id: LayoutId, name: string): void {
  closePreviewLink(preview);
  if (getCloudShareIdFromURL() !== null) setLayoutURL(id, name);
}

/**
 * Banner shown when viewing a shared layout in view-only mode.
 * Provides options to save to library or discard and return to previous layout.
 *
 * Note: This banner is NOT shown in collaborative editing mode, since the user
 * is an active participant rather than just a viewer.
 */
export function SharedLayoutBanner() {
  const t = useTranslation();
  const [previewToDiscard, setPreviewToDiscard] = useState<SharedPreviewData | null>(null);
  const [saving, setSaving] = useState(false);

  const { sharedPreview, clearSharedLayoutPreview } = useSharedPreviewStore(
    useShallow((state) => ({
      sharedPreview: state.sharedPreview,
      clearSharedLayoutPreview: state.clearSharedLayoutPreview,
    }))
  );

  const sharedLayoutPreview = sharedPreview?.layout ?? null;
  const sharedLayoutOriginalName = sharedPreview?.originalName ?? null;

  const { setActiveLayer, setActiveCategory, clearSelection } = useSelectionStore(
    useShallow((state) => ({
      setActiveLayer: state.setActiveLayer,
      setActiveCategory: state.setActiveCategory,
      clearSelection: state.clearSelection,
    }))
  );

  const { layout, importLayout } = useLayoutStore(
    useShallow((state) => ({
      layout: state.layout,
      importLayout: state.importLayout,
    }))
  );

  const { setLibrary, setActiveLayoutId } = useLibraryStore(
    useShallow((state) => ({
      setLibrary: state.setLibrary,
      setActiveLayoutId: state.setActiveLayoutId,
    }))
  );

  const clearHistory = useHistoryStore((state) => state.clear);
  const addToast = useToastStore((state) => state.addToast);
  const { showErrorToast } = useResultToast();
  const announceToScreenReader = useInteractionStore((state) => state.announceToScreenReader);

  // Check if in collaborative editing mode
  const { isCollaborative } = useCollabMode();

  // Don't render if not viewing a shared layout
  if (!sharedLayoutPreview) return null;

  // Don't render in collaborative mode - user is an active participant, not just a viewer
  if (isCollaborative) return null;

  const handleSave = async () => {
    const preview = sharedPreview;
    const fromPlan = preview?.source === 'plan';
    const noLipBins = fromPlan ? (preview.noLipBins ?? []) : [];
    const forkedName = sharedLayoutOriginalName || layout.name;
    const seen = useLayoutStore.getState().layout;
    setSaving(true);

    const outcome = await queueLibraryWrite(async (library) => {
      const { sharedPreview: open } = useSharedPreviewStore.getState();
      if (open === null) return null;
      const isStillOpen = isSamePreview(open, preview);
      const latest = () => (open === preview ? useLayoutStore.getState().layout : seen);
      let edited = latest();
      let noLipFailed = 0;
      let keptLip = 0;
      if (noLipBins.length > 0) {
        try {
          const linked = await linkNoLipDesigns(
            edited,
            noLipBins,
            ({ width, depth, height }) =>
              t('share.banner.noLipDesignName', { width, depth, height }),
            latest
          );
          edited = linked.layout;
          noLipFailed = linked.failed;
          keptLip = linked.keptLip;
        } catch {
          noLipFailed = noLipBins.length;
        }
      }
      const savedLayout = {
        ...edited,
        name: t('layouts.importedName', { name: forkedName }),
      };
      const created = await createLayoutEntry(savedLayout, library, {
        name: savedLayout.name,
        forkedFrom: { name: forkedName },
        activate: isStillOpen,
      });
      if (isOk(created) && isStillOpen) {
        const savedId = toLayoutId(created.value.layoutId);
        importLayout(savedLayout, savedId, 'init');
        setLibrary(created.value.library);
        replaceShareInURL(preview, savedId, savedLayout.name);
        clearSharedLayoutPreview();
      } else if (isOk(created)) {
        setLibrary(created.value.library);
        closePreviewLink(preview);
      }
      return { created, savedLayout, noLipFailed, keptLip };
    });

    setSaving(false);
    if (outcome === null) {
      addToast(t('toast.layoutSaveFailed'), 'error');
      return;
    }
    const { created, savedLayout, noLipFailed, keptLip } = outcome;
    if (isErr(created)) {
      showErrorToast(created.error);
      return;
    }

    if (fromPlan) trackPlanLinkSaved(savedLayout.bins.length);
    addToast(t('toast.savedToLayouts', { name: savedLayout.name }), 'success');
    if (noLipFailed > 0) addToast(t('share.banner.noLipDesignsFailed'), 'error');
    if (keptLip > 0) addToast(t('share.banner.noLipKeptLip'), 'info');
    announceToScreenReader(t('cloudShare.announce.layoutSaved', { name: savedLayout.name }));
  };

  const handleDiscard = async () => {
    try {
      // Restore the user's previous layout
      const started = await queueLibraryWrite(async () => {
        const { sharedPreview: open } = useSharedPreviewStore.getState();
        if (!isSamePreview(open, sharedPreview)) return null;
        const result = await initializeLayoutLibrary();
        if (isOk(result)) {
          const { library: restoredLibrary, activeLayout: restored } = result.value;
          importLayout(restored, restoredLibrary.activeLayoutId, 'init');
          setActiveLayoutId(restoredLibrary.activeLayoutId);
        }
        return result;
      });
      if (started === null) {
        closePreviewLink(sharedPreview);
        return;
      }
      if (isErr(started)) {
        showErrorToast(started.error);
        return;
      }
      const { library, activeLayout } = started.value;

      // Reset UI state
      clearSelection();
      if (activeLayout.layers[0]) {
        setActiveLayer(activeLayout.layers[0].id);
      }
      if (activeLayout.categories[0]) {
        setActiveCategory(activeLayout.categories[0].id);
      }

      clearHistory();

      replaceShareInURL(sharedPreview, library.activeLayoutId, activeLayout.name);
      clearSharedLayoutPreview();

      // Show feedback
      addToast(t('share.banner.discarded'), 'info');
      announceToScreenReader(t('cloudShare.announce.layoutDiscarded'));
    } catch (error) {
      console.error('[SharedLayoutBanner] Failed to restore layout:', error);
      addToast(t('toast.genericError'), 'error');
    }
  };

  return (
    <div
      ref={keepToastsBelow}
      className="flex items-center justify-between px-4 py-2 bg-accent text-on-accent"
      role="alert"
      aria-live="polite"
    >
      <div className="flex items-center gap-3">
        <svg
          className="w-5 h-5 flex-shrink-0"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1"
          />
        </svg>
        <span className="text-sm font-medium">
          {t('share.banner.viewingLayout', { name: sharedLayoutOriginalName || layout.name })}
        </span>
      </div>

      <div className="flex items-center gap-2">
        <Button
          variant="ghost"
          onClick={handleSave}
          disabled={saving}
          className="px-3 bg-surface text-content hover:bg-surface-hover"
        >
          {t('share.banner.saveToMyLayouts')}
        </Button>
        <Button
          variant="ghost"
          onClick={() => setPreviewToDiscard(sharedPreview)}
          disabled={saving}
          className="px-3 bg-surface text-content hover:bg-surface-hover"
        >
          {t('share.banner.discardConfirm')}
        </Button>
      </div>

      <ConfirmDialog
        isOpen={previewToDiscard === sharedPreview}
        title={t('share.banner.discardTitle')}
        message={t('share.banner.discardMessage')}
        confirmText={t('share.banner.discardConfirm')}
        cancelText={t('share.banner.keepViewing')}
        destructive
        onConfirm={handleDiscard}
        onCancel={() => setPreviewToDiscard(null)}
      />
    </div>
  );
}
