import { useEffect, useState } from 'react';
import { useTranslation } from '@/i18n';
import { changeLinkFromURL, settleChangeLink } from '@/shared/changes/changeLinkFragment';
import { useLayoutSwitcher } from '@/shared/hooks';
import { forgetChangeLinkOpening, openChangeLink } from '../../utils/openChangeLink';
import { AskAiChangeSetDialog } from '../AskAiChangeSetDialog';
import type { ChangeSetSource } from '../AskAiChangeSetDialog';

type Loaded = { readonly kind: 'loading' } | ChangeSetSource;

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
    />
  );
}
