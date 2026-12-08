import { useEffect, useRef, useState } from 'react';
import { useLabsStore, useSettingsStore } from '@/core/store';
import { Button } from '@/design-system';
import { useTranslation } from '@/i18n';
import { changeLinkFromURL, settleChangeLink } from '@/shared/changes/changeLinkFragment';
import { useLayoutSwitcher } from '@/shared/hooks';
import { useFeatureFlag } from '@/shared/hooks/useFeatureFlag';
import { checkAskAiAvailability, useAskAiStore } from '../../store/askAiStore';
import { forgetChangeLinkOpening, openChangeLink } from '../../utils/openChangeLink';
import { AskAiChangeSetDialog } from '../AskAiChangeSetDialog';
import type { ChangeSetSource } from '../AskAiChangeSetDialog';

type Loaded = { readonly kind: 'loading' } | ChangeSetSource;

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
              useSettingsStore.getState().updateSetting('showAskAi', true);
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

  if (loaded.kind === 'loading') return null;
  return (
    <AskAiChangeSetDialog
      source={loaded}
      open={open}
      title={t('askAi.handoff.title')}
      appliedMessage={t('askAi.handoff.applied')}
      onClose={close}
    >
      <LabsOffer />
    </AskAiChangeSetDialog>
  );
}
