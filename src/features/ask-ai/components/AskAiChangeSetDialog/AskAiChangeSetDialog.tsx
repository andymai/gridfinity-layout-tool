import { useMemo } from 'react';
import type { ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { prepareChanges } from '@/agent/reader/changes';
import { isOk } from '@/core/result';
import { useLayoutStore } from '@/core/store';
import { useToastStore } from '@/core/store/toast';
import { Button, Dialog } from '@/design-system';
import { useLocale, useTranslation } from '@/i18n';
import { useMutations } from '@/shared/contexts';
import { previewChanges } from '../../utils/changePreview';
import { FAILURE_KEYS } from '../../utils/openChangeLink';
import type { Opened } from '../../utils/openChangeLink';
import { AskAiDrawerMap } from '../AskAiDrawerMap';

export type ChangeSetSource = Exclude<Opened, { readonly kind: 'reloading' }>;

interface AskAiChangeSetDialogProps {
  readonly source: ChangeSetSource;
  readonly open: boolean;
  readonly title: string;
  /** The toast after Apply. */
  readonly appliedMessage: string;
  /** Apply, Don't apply and Close each end the dialog. */
  readonly onClose: () => void;
  /** Runs after the changes are in the layout, before the close. */
  readonly onApplied?: () => void;
  readonly children?: ReactNode;
}

/**
 * A change set for one layout, shown on that layout as it is now. Apply runs
 * it as one edit, which one Undo reverts.
 */
export function AskAiChangeSetDialog({
  source,
  open,
  title,
  appliedMessage,
  onClose,
  onApplied,
  children,
}: AskAiChangeSetDialogProps) {
  const t = useTranslation();
  const { locale } = useLocale();
  const mutations = useMutations();
  const addToast = useToastStore((s) => s.addToast);
  const { activeLayoutId, layout } = useLayoutStore(
    useShallow((s) => ({ activeLayoutId: s.activeLayoutId, layout: s.layout }))
  );

  const input = useMemo(
    () =>
      source.kind === 'ready'
        ? { summary: source.changeSet.summary, ops: source.changeSet.ops }
        : null,
    [source]
  );
  // Only the layout that the changes are for takes them.
  const elsewhere = source.kind === 'ready' && activeLayoutId !== source.changeSet.layoutId;
  const openLayout = useMemo(
    () => (activeLayoutId === null || elsewhere ? null : { id: activeLayoutId, layout }),
    [activeLayoutId, elsewhere, layout]
  );
  // The set runs again on the layout as it is here, which can differ from the
  // copy that its sender read.
  // A closed dialog stays mounted, so it stops running the set on each edit.
  const preview = useMemo(
    () => (open && input ? previewChanges(openLayout, input, t, locale) : null),
    [open, input, openLayout, t, locale]
  );

  function apply(): void {
    const prepared = prepareChanges(openLayout, input);
    if (prepared.kind !== 'preview') return;
    const result = mutations.applyChangeSet(prepared.changeSet);
    if (isOk(result)) {
      addToast(appliedMessage, 'success');
      onApplied?.();
    } else addToast(t('askAi.handoff.failed'), 'error');
    onClose();
  }

  return (
    <Dialog.Root open={open} onClose={onClose} size="md" aria-label={title}>
      <Dialog.Header title={title} closeAriaLabel={t('askAi.close')} />
      <Dialog.Body className="space-y-3 pb-4">
        {source.kind === 'failed' ? (
          <p className="text-sm text-content-secondary">{t(FAILURE_KEYS[source.failure])}</p>
        ) : (
          <>
            <p className="text-sm text-content-secondary">
              {t('askAi.handoff.layout', { name: layout.name })}
            </p>
            <p className="text-sm font-medium text-content">{source.changeSet.summary}</p>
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
        {children}
      </Dialog.Body>
      <Dialog.Footer>
        {source.kind === 'ready' && preview?.kind === 'preview' ? (
          <>
            <Button variant="secondary" onClick={onClose}>
              {t('askAi.change.dontApply')}
            </Button>
            <Button variant="primary" onClick={apply}>
              {t('askAi.change.apply')}
            </Button>
          </>
        ) : (
          <Button variant="secondary" onClick={onClose}>
            {t('askAi.handoff.close')}
          </Button>
        )}
      </Dialog.Footer>
    </Dialog.Root>
  );
}
