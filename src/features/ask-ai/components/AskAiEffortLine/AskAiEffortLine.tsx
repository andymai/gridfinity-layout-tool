import { useEffect, useRef } from 'react';
import type { JSX } from 'react';
import { Button } from '@/design-system';
import { useCurrentLocale, useTranslation } from '@/i18n';
import {
  countdown,
  freeDeep,
  missesDeep,
  offersQuick,
  quickOut,
  standardOut,
} from '../../hooks/useEffort';
import type { EffortNow } from '../../hooks/useEffort';
import type { Support } from '../../hooks/useSupport';
import { COARSE_TARGET } from '../../utils/coarseTarget';
import { sells } from '../../utils/effort';
import { effortText } from '../../utils/effortText';
import { noteLimit } from '../../utils/limitEvents';

export interface AskAiEffortLineProps extends EffortNow {
  readonly id: string;
  readonly onGetCredits: () => void;
  readonly onUseQuick: () => void;
  /** Null: Supporter time is not on sale, or would not help now. */
  readonly support?: Support | null;
}

/** Tells the analytics that the reader saw their last free questions, or that they are used up. */
function useNotedLimit(effort: EffortNow): void {
  const { on, standardFree, standardRest } = effort;
  const few = countdown(effort) !== null && on !== 'deep' ? on : null;
  const usedUp = !standardFree && (standardOut(effort) || on === 'standard');
  const own = effort.left?.network === true ? 'network' : 'own';
  const reason = standardRest?.own === true ? own : 'shared';
  const noQuick = quickOut(effort);
  useEffect(() => {
    if (few !== null) noteLimit({ stage: 'countdown', level: few });
    if (usedUp) noteLimit({ stage: 'usedUp', level: 'standard', reason });
    if (noQuick) noteLimit({ stage: 'usedUp', level: 'quick' });
  }, [few, usedUp, reason, noQuick]);
}

function LineLink({ label, onClick }: { label: string; onClick: () => void }): JSX.Element {
  return (
    <>
      {' '}
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className={`inline-flex h-auto p-0 align-baseline text-xs font-medium text-accent hover:bg-transparent hover:underline pointer-coarse:-my-3.5 ${COARSE_TARGET}`}
        onClick={onClick}
      >
        {label}
      </Button>
    </>
  );
}

/**
 * What the next question costs, how many free ones are left once they are few, and which level is
 * used up. It shows above the question field.
 */
export function AskAiEffortLine({
  id,
  onGetCredits,
  onUseQuick,
  support = null,
  ...effort
}: AskAiEffortLineProps): JSX.Element {
  const t = useTranslation();
  const locale = useCurrentLocale();
  useNotedLimit(effort);
  const line = useRef<HTMLParagraphElement>(null);
  const { usedUp, credits } = effort;
  const offersCredits =
    sells(credits) && !freeDeep(effort) && (missesDeep(effort) || usedUp.standard);
  const takeQuick = (): void => {
    // The link goes, so its focus moves to the line. On a phone, the focus on the field would open the keyboard.
    line.current?.focus({ preventScroll: true });
    onUseQuick();
  };
  return (
    <p
      ref={line}
      id={id}
      tabIndex={-1}
      className="mb-2 outline-none px-0.5 text-xs text-balance text-content-secondary pointer-coarse:mb-3.5"
    >
      {effortText(effort, t, locale)}
      {offersQuick(effort) && <LineLink label={t('askAi.free.useQuick')} onClick={takeQuick} />}
      {offersQuick(effort) && offersCredits && ' ·'}
      {offersCredits && <LineLink label={t('askAi.credits.get')} onClick={onGetCredits} />}
      {support !== null && (missesDeep(effort) || standardOut(effort)) && (
        <LineLink
          label={support.label}
          onClick={() => support.open(missesDeep(effort) ? 'deep' : 'question')}
        />
      )}
    </p>
  );
}
