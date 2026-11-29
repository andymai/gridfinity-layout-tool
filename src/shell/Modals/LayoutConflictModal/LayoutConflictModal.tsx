import { Button, Dialog } from '@/design-system';
import { useTranslation } from '@/i18n';

export type LayoutConflictChoice = 'theirs' | 'mine';

export interface LayoutConflictModalProps {
  isOpen: boolean;
  /** The choice that is being carried out, if any. */
  pending: LayoutConflictChoice | null;
  onChoose: (choice: LayoutConflictChoice) => void;
}

/**
 * Asks which copy of the open layout to keep after another window saved it
 * over edits that are not saved here. Escape and the backdrop do nothing:
 * either choice replaces one of the two copies.
 */
export function LayoutConflictModal({ isOpen, pending, onChoose }: LayoutConflictModalProps) {
  const t = useTranslation();
  return (
    <Dialog.Root open={isOpen} onClose={() => {}} dismissable={false} size="md">
      <Dialog.Header title={t('layoutConflict.title')} showCloseButton={false} />
      <Dialog.Body>
        <p className="text-sm text-content-secondary">{t('layoutConflict.message')}</p>
      </Dialog.Body>
      <Dialog.Footer>
        <Button
          variant="secondary"
          loading={pending === 'theirs'}
          disabled={pending !== null}
          onClick={() => onChoose('theirs')}
        >
          {t('layoutConflict.useTheirs')}
        </Button>
        <Button
          variant="primary"
          loading={pending === 'mine'}
          disabled={pending !== null}
          onClick={() => onChoose('mine')}
        >
          {t('layoutConflict.keepMine')}
        </Button>
      </Dialog.Footer>
    </Dialog.Root>
  );
}
