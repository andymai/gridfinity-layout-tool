import { useEffect, useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { prepareChanges } from '@/agent/reader/changes';
import type { ChangeSet } from '@/core/cqrs/changeSet';
import { isOk } from '@/core/result';
import { useLayoutStore, useLibraryStore } from '@/core/store';
import { useToastStore } from '@/core/store/toast';
import { layoutId as toLayoutId } from '@/core/types';
import { Button, Dialog } from '@/design-system';
import { useLocale, useTranslation } from '@/i18n';
import { decodeChangeLink } from '@/shared/changes/changeLink';
import {
  changeLinkFromURL,
  clearChangeLinkFromURL,
  settleChangeLink,
} from '@/shared/changes/changeLinkFragment';
import { useMutations } from '@/shared/contexts';
import { useLayoutSwitcher } from '@/shared/hooks';
import { previewChanges } from '../../utils/changePreview';
import { AskAiDrawerMap } from '../AskAiDrawerMap';

type Loaded =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly changeSet: ChangeSet }
  | { readonly kind: 'failed'; readonly message: string };

/**
 * A `#changes=` link from Ask AI on the docs. The app opens the layout that
 * the changes are for, shows them on it as it is now, and applies them as
 * one edit, which one Undo reverts, only when the reader says so.
 */
export function AskAiChangesLink() {
  const t = useTranslation();
  const { locale } = useLocale();
  const mutations = useMutations();
  const addToast = useToastStore((s) => s.addToast);
  const { switchLayout } = useLayoutSwitcher();
  const [loaded, setLoaded] = useState<Loaded>({ kind: 'loading' });
  const [open, setOpen] = useState(true);
  // A remount, as when the editor moves to a collab room, shows the changes
  // again; Apply or a close ends them.
  const close = (): void => {
    settleChangeLink();
    setOpen(false);
  };
  const { activeLayoutId, layout } = useLayoutStore(
    useShallow((s) => ({ activeLayoutId: s.activeLayoutId, layout: s.layout }))
  );

  useEffect(() => {
    const value = changeLinkFromURL();
    if (value === null) return;
    void (async () => {
      const decoded = await decodeChangeLink(value);
      if (!isOk(decoded)) {
        // A link from a newer deploy: reload into the current bundle, which
        // reads the fragment again. The recovery guard stops a reload loop.
        if (decoded.error.kind === 'newer-version') {
          const { recoverStaleBundle } = await import('@/shared/pwa/staleRecovery');
          if (await recoverStaleBundle('change_link_version').catch(() => false)) return;
        }
        // A link from a newer app stays in the address until a close, so a
        // reload after the update opens it.
        if (decoded.error.kind !== 'newer-version') clearChangeLinkFromURL();
        setLoaded({
          kind: 'failed',
          message:
            decoded.error.kind === 'newer-version'
              ? t('askAi.handoff.update')
              : decoded.error.kind === 'unsupported'
                ? t('askAi.handoff.unsupported')
                : t('askAi.handoff.damaged'),
        });
        return;
      }
      clearChangeLinkFromURL();
      const target = toLayoutId(decoded.value.layoutId);
      const known = useLibraryStore.getState().library.entries.some((e) => e.id === target);
      if (!known) {
        setLoaded({ kind: 'failed', message: t('askAi.handoff.noLayout') });
        return;
      }
      if (useLayoutStore.getState().activeLayoutId !== target) {
        const switched = await switchLayout(target);
        if (!isOk(switched)) {
          setLoaded({ kind: 'failed', message: t('askAi.handoff.noLayout') });
          return;
        }
      }
      setLoaded({ kind: 'ready', changeSet: decoded.value });
    })();
  }, [switchLayout, t]);

  const input = useMemo(
    () =>
      loaded.kind === 'ready'
        ? { summary: loaded.changeSet.summary, ops: loaded.changeSet.ops }
        : null,
    [loaded]
  );
  // Only the layout that the changes are for takes them.
  const elsewhere = loaded.kind === 'ready' && activeLayoutId !== loaded.changeSet.layoutId;
  const openLayout = useMemo(
    () => (activeLayoutId === null || elsewhere ? null : { id: activeLayoutId, layout }),
    [activeLayoutId, elsewhere, layout]
  );
  // The set runs again on the layout as it is here, which can differ from the
  // copy that the docs read.
  const preview = useMemo(
    () => (input ? previewChanges(openLayout, input, t, locale) : null),
    [input, openLayout, t, locale]
  );

  function apply(): void {
    const prepared = prepareChanges(openLayout, input);
    if (prepared.kind !== 'preview') return;
    const result = mutations.applyChangeSet(prepared.changeSet);
    if (isOk(result)) addToast(t('askAi.handoff.applied'), 'success');
    else addToast(t('askAi.handoff.failed'), 'error');
    close();
  }

  if (loaded.kind === 'loading') return null;
  return (
    <Dialog.Root open={open} onClose={close} size="md" aria-label={t('askAi.handoff.title')}>
      <Dialog.Header title={t('askAi.handoff.title')} closeAriaLabel={t('askAi.close')} />
      <Dialog.Body className="space-y-3 pb-4">
        {loaded.kind === 'failed' ? (
          <p className="text-sm text-content-secondary">{loaded.message}</p>
        ) : (
          <>
            <p className="text-sm text-content-secondary">
              {t('askAi.handoff.layout', { name: layout.name })}
            </p>
            <p className="text-sm font-medium text-content">{loaded.changeSet.summary}</p>
            {preview && preview.lines.length > 0 && (
              <ul className="list-disc space-y-0.5 pl-5 text-xs text-content-secondary">
                {preview.lines.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            )}
            {preview?.kind === 'preview' && (
              <>
                <AskAiDrawerMap
                  grid={preview.grid}
                  bins={preview.bins}
                  label={t('askAi.change.mapLabel')}
                />
                <p className="text-xs text-content-tertiary">
                  {preview.stashed > 0
                    ? t('askAi.change.undoWithStash', { count: preview.stashed })
                    : t('askAi.change.undo')}
                </p>
              </>
            )}
            {preview?.kind === 'refused' && (
              <p className="text-xs text-warning" role="status">
                {t('askAi.change.refused', { reason: preview.reason })}
              </p>
            )}
            {preview?.kind === 'unavailable' && (
              <p className="text-xs text-content-secondary">
                {elsewhere ? t('askAi.change.otherLayout') : t('askAi.change.unavailable')}
              </p>
            )}
          </>
        )}
      </Dialog.Body>
      <Dialog.Footer>
        {loaded.kind === 'ready' && preview?.kind === 'preview' ? (
          <>
            <Button variant="secondary" onClick={close}>
              {t('askAi.change.dontApply')}
            </Button>
            <Button variant="primary" onClick={apply}>
              {t('askAi.change.apply')}
            </Button>
          </>
        ) : (
          <Button variant="secondary" onClick={close}>
            {t('askAi.handoff.close')}
          </Button>
        )}
      </Dialog.Footer>
    </Dialog.Root>
  );
}
