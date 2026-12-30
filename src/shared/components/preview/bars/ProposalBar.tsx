import { useEffect, useId, useRef } from 'react';
import { Button, cn } from '@/design-system';
import { useTranslation } from '@/i18n';
import { usePreviewAnswer } from '@/shared/askAi/previewAnswer';
import type { PreviewAnswer } from '@/shared/askAi/previewAnswer';
import { BAR } from './BarButton';
import { useLabelsFit } from './useLabelsFit';

const PRESS = 'h-7 px-3 text-label whitespace-nowrap pointer-coarse:min-h-[44px]';

/** The tools under the model, or those over it where a panel has the bottom. */
const TOOLS = ['[data-at-bottom] [role="toolbar"]', '[data-at-top] [role="toolbar"]'];

function focusTools(): void {
  for (const bar of TOOLS.flatMap((place) => [...document.querySelectorAll(place)])) {
    const tool =
      bar.querySelector<HTMLElement>('button[aria-pressed="true"]') ?? bar.querySelector('button');
    tool?.focus({ preventScroll: true });
    // A hidden bar does not take it.
    if (tool !== null && document.activeElement === tool) return;
  }
}

function Bar({ applyLabel, apply, discard, focusChat }: PreviewAnswer) {
  const t = useTranslation();
  const textId = useId();
  const text = t('binDesigner.preview.proposedBadge');
  const no = t('askAi.change.dontApply');
  const [box, oneLine] = useLabelsFit([text, no, applyLabel].join('|'));

  // The button that was pressed goes with the bar, and the keyboard goes on from here.
  const pressed = useRef(false);
  useEffect(
    () => () => {
      if (pressed.current && document.activeElement === document.body) focusTools();
    },
    []
  );
  const answer = (send: (() => void) | null): void => {
    pressed.current = true;
    send?.();
    focusChat?.();
  };

  return (
    <div
      ref={box}
      data-at-bottom=""
      role="group"
      aria-labelledby={textId}
      className={cn(
        BAR,
        'pointer-events-auto text-label text-content',
        oneLine ? 'gap-x-3 whitespace-nowrap' : 'max-w-full flex-col text-center'
      )}
    >
      <span id={textId} role="status" className="px-2 font-medium">
        {text}
      </span>
      <div className={cn('flex gap-1', !oneLine && 'flex-wrap justify-center')}>
        <Button
          size="sm"
          variant="ghost"
          touchTarget={false}
          className={PRESS}
          disabled={discard === null}
          onClick={() => answer(discard)}
        >
          {no}
        </Button>
        <Button
          size="sm"
          variant="primary"
          touchTarget={false}
          className={PRESS}
          disabled={apply === null}
          onClick={() => answer(apply)}
        >
          {applyLabel}
        </Button>
      </div>
    </div>
  );
}

/**
 * Takes the answer to a proposed change on the 3D view that previews it. The
 * bar has the place of the tools, which a preview does not offer.
 */
export function ProposalBar() {
  const answer = usePreviewAnswer((s) => s.answer);
  return answer && <Bar {...answer} />;
}
