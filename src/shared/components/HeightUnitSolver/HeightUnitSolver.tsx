import { Fragment, useMemo } from 'react';
import type { ReactNode } from 'react';
import { useTranslation } from '@/i18n';
import {
  solveUnitsUnderCeiling,
  stackedTotalMm,
  LIP_PROTRUSION_MM,
  stackJunctionMm,
} from '@/shared/utils/heightUnits';

const PART_SEPARATOR = ' · ';

// A value wider than the row (large text) breaks only between its parts.
function keepPartsWhole(text: string): ReactNode[] {
  return text.split(PART_SEPARATOR).map((part, index) => (
    <Fragment key={part}>
      {index > 0 && PART_SEPARATOR}
      <span className="whitespace-nowrap">{part}</span>
    </Fragment>
  ));
}

interface HeightUnitSolverProps {
  /** The layout's height unit in mm. Held fixed — this solver never rewrites it. */
  heightUnitMm: number;
  /** Measured internal drawer height in mm, or undefined when unmeasured. */
  ceilingMm: number | undefined;
  /**
   * Solid material the baseplate puts UNDER a seated stack (its floor depth,
   * 0 for the common no-magnet plate). The drawer-ceiling check charges every
   * column this rise, so the solver must budget under the same number or the
   * two adjacent panels contradict each other.
   */
  plateRiseMm?: number;
  /** The layout's low-profile base: its feet sink less into the bin below. */
  lowProfileBase?: boolean;
  variant?: 'desktop' | 'mobile';
}

const round2 = (n: number): number => Math.round(n * 100) / 100;

/** Stack depths offered. Past three the bins are too short to be useful. */
const STACK_COUNTS = [1, 2, 3] as const;

/**
 * Which bin heights fit under the drawer, at the unit the layout already uses.
 *
 * Deliberately not the inverse of a target height. Solving for `heightUnitMm`
 * lands on the ceiling exactly but yields a non-standard unit, so the bins stop
 * stacking with stock Gridfinity — and it rewrites a global that every bin in
 * the layout reads. Holding the unit and reporting the tallest whole-unit bin
 * per stack depth answers the question without either cost; the leftover is
 * shown so dead space is a choice rather than a surprise.
 */
export function HeightUnitSolver({
  heightUnitMm,
  ceilingMm,
  plateRiseMm = 0,
  lowProfileBase,
  variant = 'desktop',
}: HeightUnitSolverProps) {
  const t = useTranslation();
  const junctionMm = stackJunctionMm(lowProfileBase);

  const rows = useMemo(
    () =>
      ceilingMm === undefined
        ? []
        : STACK_COUNTS.map((count) => {
            const budgetMm = ceilingMm - plateRiseMm;
            const units = solveUnitsUnderCeiling(budgetMm, heightUnitMm, count, junctionMm);
            if (units === null) return { count, units: null, totalMm: 0, slackMm: 0 };
            const totalMm = stackedTotalMm(units, heightUnitMm, count, junctionMm);
            return { count, units, totalMm, slackMm: budgetMm - totalMm };
          }),
    [ceilingMm, heightUnitMm, plateRiseMm, junctionMm]
  );

  const labelClass = variant === 'mobile' ? 'text-sm' : 'text-xs';

  if (ceilingMm === undefined) {
    return <p className={`text-content-tertiary ${labelClass}`}>{t('stackSolver.unmeasured')}</p>;
  }

  return (
    <div className={`space-y-2 ${labelClass}`}>
      <p className="text-content-tertiary">
        {junctionMm >= LIP_PROTRUSION_MM
          ? t('stackSolver.description', {
              junction: round2(junctionMm),
              shortfall: round2(junctionMm - LIP_PROTRUSION_MM),
            })
          : t('stackSolver.descriptionMore', {
              junction: round2(junctionMm),
              extra: round2(LIP_PROTRUSION_MM - junctionMm),
            })}
      </p>
      <p className="text-content-tertiary">
        {t('stackSolver.ceiling', {
          ceiling: round2(ceilingMm),
          unit: round2(heightUnitMm),
        })}
      </p>
      <ul className="space-y-1">
        {rows.map((row) => (
          <li
            key={row.count}
            className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5"
          >
            <span className="whitespace-nowrap text-content-secondary">
              {row.count === 1
                ? t('stackSolver.rowSingle')
                : t('stackSolver.rowStacked', { count: row.count })}
            </span>
            <span
              className={`ml-auto text-right ${
                row.units === null ? 'text-content-tertiary' : 'text-content'
              }`}
            >
              {row.units === null
                ? t('stackSolver.rowNoFit')
                : keepPartsWhole(
                    t('stackSolver.rowFit', {
                      units: row.units,
                      total: round2(row.totalMm),
                      slack: round2(row.slackMm),
                    })
                  )}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
