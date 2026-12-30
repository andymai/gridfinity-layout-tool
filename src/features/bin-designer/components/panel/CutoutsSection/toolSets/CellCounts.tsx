import { cn, Stepper } from '@/design-system';
import { useTranslation } from '@/i18n';
import { TOOL_SET_LIMITS } from '@/features/bin-designer/types';
import { TOOL_FAMILIES } from '@/shared/toolSets/catalog';

export interface CellCountsProps {
  /** One size key for each cell. */
  readonly sizes: readonly string[];
  readonly onChange: (sizes: string[]) => void;
}

const { table, text } = TOOL_FAMILIES.roundCell;

/** How many cells of each size a battery set holds. */
export function CellCounts({ sizes, onChange }: CellCountsProps) {
  const t = useTranslation();
  const spare = TOOL_SET_LIMITS.maxSizes - sizes.length;
  const full = spare <= 0;
  const countOf = (key: string): number => sizes.filter((size) => size === key).length;
  const setCount = (key: string, next: number) => {
    const count = Math.min(countOf(key) + spare, Math.max(0, Math.round(next)));
    onChange(
      table.metric.flatMap((entry) =>
        Array.from({ length: entry.key === key ? count : countOf(entry.key) }, () => entry.key)
      )
    );
  };

  return (
    <div>
      <div
        role="group"
        aria-label={t('binDesigner.toolSets.sizes')}
        className="grid grid-cols-2 gap-3 sm:grid-cols-4"
      >
        {table.metric.map(({ key }) => {
          const count = countOf(key);
          const what = t(text.pocket.metric, { size: key });
          return (
            <div key={key} className="flex flex-col gap-1">
              <span className="text-xs text-content-secondary" aria-hidden="true">
                {key}
              </span>
              <Stepper
                value={count}
                onChange={(next) => setCount(key, next)}
                onStep={(delta) => setCount(key, count + delta)}
                min={0}
                max={count + spare}
                fullWidth
                aria-label={what}
                decreaseLabel={t('common.decreaseAria', { what })}
                increaseLabel={t('common.increaseAria', { what })}
              />
            </div>
          );
        })}
      </div>
      <p role="status" className={cn('text-xs text-warning', full && 'mt-2')}>
        {full && t('binDesigner.toolSets.cellLimit', { n: TOOL_SET_LIMITS.maxSizes })}
      </p>
    </div>
  );
}
