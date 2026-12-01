import { Button, Dialog } from '@/design-system';
import { useTranslation } from '@/i18n';
import type { ServerTraceAnswer } from '../../serverTraceConsent';

interface ServerTraceAskProps {
  readonly open: boolean;
  /** The reader's answer, or null when they close the question without one. */
  readonly onAnswer: (answer: ServerTraceAnswer | null) => void;
}

/** The question a scan asks once in this browser, before its first upload to the trace server. */
export function ServerTraceAsk({ open, onAnswer }: ServerTraceAskProps) {
  const t = useTranslation();
  return (
    <Dialog.Root open={open} onClose={() => onAnswer(null)} size="md">
      <Dialog.Header
        title={t('scan.serverTrace.ask.title')}
        closeAriaLabel={t('common.closeDialog')}
      />
      <Dialog.Body>
        <p className="text-sm text-content-secondary">{t('scan.serverTrace.ask.body')}</p>
      </Dialog.Body>
      <Dialog.Footer>
        <Button variant="ghost" onClick={() => onAnswer('declined')}>
          {t('scan.serverTrace.ask.deny')}
        </Button>
        <Button variant="primary" onClick={() => onAnswer('allowed')}>
          {t('scan.serverTrace.ask.allow')}
        </Button>
      </Dialog.Footer>
    </Dialog.Root>
  );
}
