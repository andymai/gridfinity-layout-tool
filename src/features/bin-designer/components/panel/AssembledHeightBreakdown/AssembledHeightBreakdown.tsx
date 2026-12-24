/**
 * Assembled-height readout under the Dimensions section.
 *
 * The W×D×H line above it is the bin's PRINTED body — what you check against a
 * print bed. This is what the design stands at once it is seated on a baseplate
 * with its lid on, which is the number drawer clearance actually depends on.
 * The two differ by more than the stacking lip, so both are labelled rather
 * than one silently replacing the other.
 */

import { Button } from '@/design-system';
import { ChevronDownIcon } from '@/design-system/Icon';
import { useTranslation } from '@/i18n';
import { useMeasureUnit } from '@/shared/hooks/useMeasureUnit';
import { useAssembledHeight } from '@/features/bin-designer/hooks/useAssembledHeight';
import { ASSEMBLED_SEGMENT_LABEL_KEYS } from '@/shared/printSettings/assembledHeight';

export function AssembledHeightBreakdown() {
  const t = useTranslation();
  const { readout, readoutValue, symbol, mmTitle } = useMeasureUnit();
  const { breakdown, expanded, toggleExpanded, clearance } = useAssembledHeight();

  return (
    <div className="space-y-1">
      <Button
        type="button"
        variant="ghost"
        onClick={toggleExpanded}
        aria-expanded={expanded}
        className="-mx-1 flex w-[calc(100%+0.5rem)] items-center justify-between gap-2 px-1 py-1 text-xs"
      >
        <span className="flex items-center gap-1 text-content-tertiary">
          {t('assembledHeight.title')}
          <ChevronDownIcon
            size="xs"
            className={`transition-transform ${expanded ? '' : '-rotate-90'}`}
          />
        </span>
        <span className="tabular-nums text-content-secondary" title={mmTitle(breakdown.totalMm)}>
          {readout(breakdown.totalMm)}
        </span>
      </Button>

      {expanded && (
        <dl className="space-y-0.5 pl-1 text-label text-content-tertiary">
          {breakdown.segments.map((segment) => (
            <div key={segment.kind}>
              <div className="flex items-baseline justify-between gap-2">
                <dt>{t(ASSEMBLED_SEGMENT_LABEL_KEYS[segment.kind])}</dt>
                <dd className="tabular-nums" title={mmTitle(segment.mm)}>
                  {readout(segment.mm)}
                </dd>
              </div>
              {/* The plate row is the counter-intuitive one: it usually reads
                  0mm because the bin's base drops into the pockets. Say so, or
                  it looks like a broken number. */}
              {segment.kind === 'baseplate' && breakdown.nestedMm > 0 && (
                <p className="text-micro text-content-tertiary/70">
                  {t('assembledHeight.nestedNote', {
                    plate: readoutValue(breakdown.baseplatePrintedMm),
                    nested: readoutValue(breakdown.nestedMm),
                    unit: symbol,
                  })}
                </p>
              )}
            </div>
          ))}
        </dl>
      )}

      {clearance && (
        <p
          className={`pl-1 text-label ${clearance.fits ? 'text-content-tertiary' : 'text-warning'}`}
        >
          {clearance.fits
            ? t('assembledHeight.fits', { slack: readoutValue(clearance.slackMm), unit: symbol })
            : t('assembledHeight.overflows', {
                over: readoutValue(-clearance.slackMm),
                unit: symbol,
              })}
        </p>
      )}
    </div>
  );
}
