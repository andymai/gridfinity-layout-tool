import { useId } from 'react';
import type { PlanView } from '@/agent/contract';
import { Button } from '@/design-system';
import { useTranslation } from '@/i18n';
import { useAskAiPrefs } from '../../store/askAiPrefs';
import { AskAiDrawerMap } from '../AskAiDrawerMap';
import { AskAiNote } from '../AskAiNote';

export interface AskAiPlanCardProps {
  readonly plan: PlanView;
  readonly onOpen: (plan: PlanView) => void;
}

/** A plan from plan_layout. Open shows it in the editor as a preview that the reader can save. */
export function AskAiPlanCard({ plan, onOpen }: AskAiPlanCardProps) {
  const t = useTranslation();
  const hintId = useId();
  const openedOnce = useAskAiPrefs((s) => s.openedPlanOnce);
  const empty = plan.bins.length === 0 && plan.stashed.length === 0;
  const caption = [
    t('askAi.plan.grid', { width: String(plan.grid.width), depth: String(plan.grid.depth) }),
    empty ? t('askAi.plan.empty') : t('askAi.plan.bins', { count: plan.bins.length }),
    ...(plan.stashed.length > 0 ? [t('askAi.plan.stashed', { count: plan.stashed.length })] : []),
    ...((plan.designBins ?? 0) > 0
      ? [t('askAi.plan.designs', { count: String(plan.designBins) })]
      : []),
  ].join(' · ');
  // The drawing in words: the label of the map gives only the counts.
  const lines = [
    ...plan.bins.map(({ label, layer, ...bin }) => {
      const width = String(bin.width);
      const depth = String(bin.depth);
      const x = String(bin.x);
      const y = String(bin.y);
      return layer > 1
        ? t('askAi.plan.binOnLayer', { label, width, depth, x, y, layer: String(layer) })
        : t('askAi.plan.bin', { label, width, depth, x, y });
    }),
    ...plan.stashed.map((bin) =>
      t('askAi.plan.stashedBin', { label: bin.label, reason: bin.reason })
    ),
  ];
  return (
    <figure className="m-0 overflow-hidden rounded-[10px] border border-stroke-subtle bg-surface/50">
      <div className="flex justify-center bg-surface px-3.5 pt-3.5 pb-2.5">
        <AskAiDrawerMap
          grid={plan.grid}
          bins={plan.bins}
          label={`${plan.title}: ${caption}`}
          className="max-w-[300px]"
        />
      </div>
      <figcaption className="border-t border-stroke-subtle px-3.5 py-3">
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-content">{plan.title}</p>
            <p className="mt-0.5 font-mono text-xs text-content-tertiary">{caption}</p>
          </div>
          <Button
            size="sm"
            variant="secondary"
            className="h-8 flex-none px-3"
            aria-describedby={openedOnce ? undefined : hintId}
            onClick={() => onOpen(plan)}
          >
            {t('askAi.plan.open')}
          </Button>
        </div>
        {!openedOnce && (
          <AskAiNote id={hintId} className="mt-2.5">
            {t('askAi.plan.openHint')}
          </AskAiNote>
        )}
      </figcaption>
      {lines.length > 0 && (
        <ul className="sr-only">
          {lines.map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </ul>
      )}
    </figure>
  );
}
