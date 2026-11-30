import { useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { prepareChanges } from '@/agent/reader/changes';
import { isOk } from '@/core/result';
import { useLabsStore, useLayoutStore } from '@/core/store';
import { useToastStore } from '@/core/store/toast';
import { Button, Dialog } from '@/design-system';
import { useLocale, useTranslation } from '@/i18n';
import { changeLinkFromURL, settleChangeLink } from '@/shared/changes/changeLinkFragment';
import { useMutations } from '@/shared/contexts';
import { useLayoutSwitcher } from '@/shared/hooks';
import { useFeatureFlag } from '@/shared/hooks/useFeatureFlag';
import { checkAskAiAvailability, useAskAiStore } from '../../store/askAiStore';
import { previewChanges } from '../../utils/changePreview';
import { FAILURE_KEYS, forgetChangeLinkOpening, openChangeLink } from '../../utils/openChangeLink';
import type { Opened } from '../../utils/openChangeLink';
import { AskAiDrawerMap } from '../AskAiDrawerMap';

type Loaded = { readonly kind: 'loading' } | Exclude<Opened, { readonly kind: 'reloading' }>;

/**
 * The docs hand changes to the app only while its door is open to everyone,
 * so a reader who has Ask AI off in Labs gets the Labs card here, with its
 * switch as a button.
 */
function LabsOffer() {
  const t = useTranslation();
  const door = useAskAiStore((s) => s.door);
  const flagOn = useFeatureFlag('ask_ai');
  const [turnedOn, setTurnedOn] = useState(false);
  const note = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    void checkAskAiAvailability();
  }, []);
  // The note takes the place of the focused button, so it takes the focus too.
  useEffect(() => {
    if (turnedOn && flagOn) note.current?.focus();
  }, [turnedOn, flagOn]);

  if (!door || (flagOn && !turnedOn)) return null;
  return (
    <div className="space-y-2 border-t border-stroke-subtle pt-3">
      {flagOn ? (
        <p
          ref={note}
          tabIndex={-1}
          className="text-xs text-content-secondary outline-none"
          role="status"
        >
          {t('askAi.labsOffer.on')}
        </p>
      ) : (
        <>
          <p className="text-sm font-medium text-content">{t('labs.askAi.name')}</p>
          <p className="text-xs text-content-secondary">{t('labs.askAi.description')}</p>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              useLabsStore.getState().enableFeature('ask_ai');
              setTurnedOn(true);
            }}
          >
            {t('askAi.labsOffer.turnOn')}
          </Button>
        </>
      )}
    </div>
  );
}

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
    forgetChangeLinkOpening();
    setOpen(false);
  };
  const { activeLayoutId, layout } = useLayoutStore(
    useShallow((s) => ({ activeLayoutId: s.activeLayoutId, layout: s.layout }))
  );

  useEffect(() => {
    const value = changeLinkFromURL();
    if (value === null) return;
    let live = true;
    void openChangeLink(value, switchLayout).then((opened) => {
      if (live && opened.kind !== 'reloading') setLoaded(opened);
    });
    return () => {
      live = false;
    };
  }, [switchLayout]);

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
  // A closed dialog stays mounted, so it stops running the set on each edit.
  const preview = useMemo(
    () => (open && input ? previewChanges(openLayout, input, t, locale) : null),
    [open, input, openLayout, t, locale]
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
          <p className="text-sm text-content-secondary">{t(FAILURE_KEYS[loaded.failure])}</p>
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
                  tone="change"
                />
                <p className="text-xs text-content-tertiary">{t('askAi.change.undoNote')}</p>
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
        <LabsOffer />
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
