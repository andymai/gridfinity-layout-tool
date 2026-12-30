import { useEffect, useState } from 'react';
import { useTranslation } from '@/i18n';
import { useProposalReviewStore } from '@/shared/changes/proposalReview';
import { lazyWithRetry, namedExport } from '@/shared/utils/lazyWithRetry';
import { LoadingFallback } from '@/shared/components/LoadingFallback';
import { DialogMountBoundary } from '@/shared/components/BackgroundMountBoundary';
import type { SettingsTabId } from './types';

const SettingsModal = lazyWithRetry(() => import('./index').then(namedExport('SettingsModal')));

/**
 * Global host for the app-wide settings modal. Mounted once at the app root so
 * the `open-settings-modal` event opens settings from every view (the header
 * cog, the sidebar account link, the command palette), not just the layout
 * sidebar (#4034). Dispatchers may carry a `detail.tab` to deep-link a tab, with
 * a `detail.section` in it, or omit the detail entirely.
 */
export function GlobalSettingsModal() {
  const t = useTranslation();
  const [isOpen, setIsOpen] = useState(false);
  const [initial, setInitial] = useState<{ tab?: SettingsTabId; section?: string } | null>(null);

  useEffect(() => {
    const handleOpen = (e: Event) => {
      setInitial((e as CustomEvent<{ tab?: SettingsTabId; section?: string } | null>).detail);
      setIsOpen(true);
    };
    window.addEventListener('open-settings-modal', handleOpen);
    return () => window.removeEventListener('open-settings-modal', handleOpen);
  }, []);

  // A review of a proposal shows on the layout, behind this modal.
  useEffect(
    () =>
      useProposalReviewStore.subscribe((state) => {
        if (state.review !== null) setIsOpen(false);
      }),
    []
  );

  if (!isOpen) return null;
  const close = () => {
    setIsOpen(false);
    setInitial(null);
  };
  return (
    <DialogMountBoundary
      mountName="SettingsModal"
      loading={<LoadingFallback variant="overlay" label={t('loading.settings')} />}
      onClose={close}
    >
      <SettingsModal
        isOpen={isOpen}
        onClose={close}
        initialTab={initial?.tab}
        initialSection={initial?.section}
      />
    </DialogMountBoundary>
  );
}
