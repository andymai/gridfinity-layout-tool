import { useCallback, useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { Button, Dialog, EmptyState, Input } from '@/design-system';
import { useTranslation } from '@/i18n';
import { isOk, isErr } from '@/core/result';
import { designId as toDesignId } from '@/core/types';
import { useToastStore } from '@/core/store/toast';
import { showErrorToast } from '@/shared/hooks/useResultToast';
import { useDesignerStore } from '@/features/bin-designer/store';
import { useDesignVersionStore } from '@/features/bin-designer/store/versionStore';
import {
  isDesignPreviewActive,
  useDesignPreviewActive,
} from '@/features/bin-designer/store/designPreview';
import { loadDesign, branchFromVersion } from '@/features/bin-designer/storage/DesignerStorage';
import { MAX_VERSIONS_PER_DESIGN } from '@/features/bin-designer/types';
import type { DesignVersionContent, DesignVersionSummary } from '@/features/bin-designer/types';
import { VersionEntry } from './VersionEntry';

export interface VersionHistoryProps {
  readonly open: boolean;
  readonly onClose: () => void;
}

/**
 * Named version history for the open design.
 *
 * A dialog rather than a docked drawer because the designer has four responsive
 * layout trees and no drawer primitive; the adjacent "Designs" header button
 * already opens a dialog, so this matches the surface it sits beside.
 */
export function VersionHistory({ open, onClose }: VersionHistoryProps) {
  const t = useTranslation();
  const addToast = useToastStore((s) => s.addToast);

  const { currentDesignId, designName, params, itemKind, envelope, structure } = useDesignerStore(
    useShallow((s) => ({
      currentDesignId: s.currentDesignId,
      designName: s.designName,
      params: s.params,
      itemKind: s.itemKind,
      envelope: s.envelope,
      structure: s.structure,
    }))
  );
  const restoreVersion = useDesignerStore((s) => s.restoreVersion);
  // A version holds the scene as the live canvas shows it, and a restore swaps
  // the design under a preview, so both wait for the preview to go.
  const previewActive = useDesignPreviewActive();
  const previewBlocked = previewActive ? t('binDesigner.preview.applyOrDiscardFirst') : undefined;

  const {
    versions,
    isLoading,
    loadForDesign,
    saveVersion,
    readVersion,
    rename,
    setPinned,
    remove,
  } = useDesignVersionStore(
    useShallow((s) => ({
      versions: s.versions,
      isLoading: s.isLoading,
      loadForDesign: s.loadForDesign,
      saveVersion: s.saveVersion,
      readVersion: s.readVersion,
      rename: s.rename,
      setPinned: s.setPinned,
      remove: s.remove,
    }))
  );

  const [naming, setNaming] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [busy, setBusy] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (naming) nameRef.current?.focus();
  }, [naming]);

  useEffect(() => {
    if (open && currentDesignId) void loadForDesign(toDesignId(currentDesignId));
  }, [open, currentDesignId, loadForDesign]);

  /** The slice of the working state a version restores. */
  const captureContent = useCallback(
    (): DesignVersionContent => ({
      name: designName,
      ...(itemKind === 'bin' ? { params } : { kind: itemKind, envelope, structure }),
    }),
    [designName, itemKind, params, envelope, structure]
  );

  // The design's stored thumbnail is the freshest render of the state being
  // captured (autosave and the background regenerator keep it current), so a
  // version reuses it rather than forcing a re-render of the 3D scene.
  const captureThumbnail = useCallback(async (id: string): Promise<string | null> => {
    const result = await loadDesign(toDesignId(id));
    return isOk(result) ? result.value.thumbnail : null;
  }, []);

  const announceEvictions = useCallback(() => {
    const evicted = useDesignVersionStore.getState().lastEvicted;
    for (const victim of evicted) {
      const key =
        victim.origin === 'pre-restore'
          ? 'binDesigner.versions.evictedAutomatic'
          : 'binDesigner.versions.evicted';
      addToast(t(key, { name: victim.name }), 'info');
    }
    useDesignVersionStore.getState().clearEvicted();
  }, [addToast, t]);

  const handleSave = async () => {
    if (!currentDesignId || isDesignPreviewActive()) return;
    const name = draftName.trim() || designName;
    setBusy(true);
    try {
      const saved = await saveVersion(
        toDesignId(currentDesignId),
        name,
        captureContent(),
        await captureThumbnail(currentDesignId)
      );
      if (saved) {
        addToast(t('binDesigner.versions.saved', { name: saved.name }), 'success');
        announceEvictions();
      }
      setNaming(false);
      setDraftName('');
    } finally {
      setBusy(false);
    }
  };

  const handleRestore = async (version: DesignVersionSummary) => {
    if (!currentDesignId || isDesignPreviewActive()) return;
    setBusy(true);
    try {
      const content = await readVersion(version.id);
      if (!content) return;

      // Captured BEFORE the swap: undo is bounded and lost on reload, so this
      // is the only thing standing between a restore and work the user never
      // named. If the capture fails there is no checkpoint, so the restore does
      // not happen either — overwriting with nothing to go back to is the exact
      // outcome this flow exists to prevent. `saveVersion` has already surfaced
      // the storage error.
      const backupName = t('binDesigner.versions.preRestoreName');
      const backup = await saveVersion(
        toDesignId(currentDesignId),
        backupName,
        captureContent(),
        await captureThumbnail(currentDesignId),
        'pre-restore'
      );
      if (!backup) return;
      // A preview can open while the reads and the backup above run.
      if (isDesignPreviewActive()) {
        addToast(t('binDesigner.preview.applyOrDiscardFirst'), 'info');
        return;
      }

      restoreVersion(content);
      addToast(
        t('binDesigner.versions.restored', { name: version.name, backup: backupName }),
        'success'
      );
      announceEvictions();
      onClose();
    } finally {
      setBusy(false);
    }
  };

  /**
   * A branch is an independent design, so this leaves the current one alone and
   * does not navigate: the user asked to keep this state, not to leave it. The
   * toast names both ends so the new design is findable in the Designs list.
   */
  const handleBranch = async (version: DesignVersionSummary) => {
    if (!currentDesignId) return;
    setBusy(true);
    try {
      const name = `${designName} (${version.name})`;
      const result = await branchFromVersion(toDesignId(currentDesignId), version.id, name);
      if (isErr(result)) {
        showErrorToast(result.error);
        return;
      }
      addToast(
        t('binDesigner.versions.branched', { name: result.value.name, version: version.name }),
        'success'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (version: DesignVersionSummary) => {
    await remove(version.id);
    addToast(t('binDesigner.versions.deleted', { name: version.name }), 'info');
  };

  return (
    <Dialog.Root open={open} onClose={onClose} size="lg">
      <Dialog.Header
        title={t('binDesigner.versions.title')}
        closeAriaLabel={t('common.closeDialog')}
      />
      <Dialog.Body>
        {!currentDesignId ? (
          <EmptyState
            title={t('binDesigner.versions.emptyTitle')}
            description={t('binDesigner.versions.unsavedDesign')}
          />
        ) : (
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs text-content-tertiary">
                {t('binDesigner.versions.count', {
                  count: versions.length,
                  max: MAX_VERSIONS_PER_DESIGN,
                })}
              </p>
              {!naming && (
                <Button
                  variant="primary"
                  size="sm"
                  disabled={busy || previewActive}
                  aria-describedby={previewActive ? 'versions-preview-blocked' : undefined}
                  onClick={() => setNaming(true)}
                >
                  {t('binDesigner.versions.save')}
                </Button>
              )}
            </div>
            {previewBlocked && (
              <p id="versions-preview-blocked" className="text-xs text-content-tertiary">
                {previewBlocked}
              </p>
            )}

            {naming && (
              <div className="flex flex-col gap-2 rounded-sm border border-stroke-subtle bg-surface-elevated p-3">
                <Input
                  ref={nameRef}
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleSave();
                    if (e.key === 'Escape') setNaming(false);
                  }}
                  placeholder={t('binDesigner.versions.namePlaceholder')}
                  aria-label={t('binDesigner.versions.namePlaceholder')}
                />
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs text-content-tertiary">
                    {t('binDesigner.versions.nameHint')}
                  </p>
                  <div className="flex items-center gap-1">
                    <Button variant="ghost" size="sm" onClick={() => setNaming(false)}>
                      {t('binDesigner.versions.cancel')}
                    </Button>
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={busy || previewActive}
                      onClick={() => void handleSave()}
                    >
                      {t('binDesigner.versions.confirmSave')}
                    </Button>
                  </div>
                </div>
              </div>
            )}

            {!isLoading && versions.length === 0 ? (
              <EmptyState
                title={t('binDesigner.versions.emptyTitle')}
                description={t('binDesigner.versions.emptyBody')}
              />
            ) : (
              <ul className="rounded-sm border border-stroke-subtle">
                {versions.map((version) => (
                  <VersionEntry
                    key={version.id}
                    version={version}
                    busy={busy}
                    restoreBlockedReason={previewBlocked}
                    onRestore={(v) => void handleRestore(v)}
                    onRename={(v, name) => void rename(v.id, name)}
                    onTogglePin={(v) => void setPinned(v.id, !v.pinned)}
                    onDelete={(v) => void handleDelete(v)}
                    onBranch={(v) => void handleBranch(v)}
                  />
                ))}
              </ul>
            )}
          </div>
        )}
      </Dialog.Body>
    </Dialog.Root>
  );
}
