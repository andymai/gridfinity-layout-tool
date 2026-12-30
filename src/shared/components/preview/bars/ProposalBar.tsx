import { useId } from 'react';
import { Button, cn } from '@/design-system';
import { useTranslation } from '@/i18n';
import { usePreviewAnswer } from '@/shared/askAi/previewAnswer';
import { BAR } from './BarButton';

const PRESS = 'h-7 px-3 text-label whitespace-nowrap pointer-coarse:min-h-[44px]';

/**
 * Takes the answer to a proposed change on the 3D view that previews it. The
 * bar has the place of the tools, which a preview does not offer.
 */
export function ProposalBar() {
  const t = useTranslation();
  const textId = useId();
  const answer = usePreviewAnswer((s) => s.answer);
  if (answer === null) return null;
  const { applyLabel, apply, discard } = answer;
  return (
    <div
      data-at-bottom=""
      role="group"
      aria-labelledby={textId}
      className={cn(
        BAR,
        'pointer-events-auto max-w-full flex-wrap justify-center gap-x-3 gap-y-0.5 text-label text-content'
      )}
    >
      <span id={textId} role="status" className="px-2 font-medium">
        {t('binDesigner.preview.proposedBadge')}
      </span>
      <div className="flex gap-1">
        <Button
          size="sm"
          variant="ghost"
          touchTarget={false}
          className={PRESS}
          disabled={discard === null}
          onClick={() => discard?.()}
        >
          {t('binDesigner.cutouts.scanImport.landing.discard')}
        </Button>
        <Button
          size="sm"
          variant="primary"
          touchTarget={false}
          className={PRESS}
          disabled={apply === null}
          onClick={() => apply?.()}
        >
          {applyLabel}
        </Button>
      </div>
    </div>
  );
}
