import { useTranslation } from '@/i18n';
import { usePreviewAnswer } from '@/shared/askAi/previewAnswer';
import type { ExportNotReady } from './ExportNotReadyNotice';

/** For the time that a proposed change shows: the answers of its card, in the export window. */
export function usePreviewNotReady(): ExportNotReady {
  const t = useTranslation();
  const answer = usePreviewAnswer((s) => s.answer);
  return {
    message: t('export.previewFirst'),
    actions: answer
      ? [
          { label: answer.applyLabel, onClick: answer.apply, primary: true },
          { label: t('askAi.change.dontApply'), onClick: answer.discard },
        ]
      : [],
  };
}
