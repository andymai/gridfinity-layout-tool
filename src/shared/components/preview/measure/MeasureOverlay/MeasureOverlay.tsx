/**
 * DOM chrome for the 3D measuring tool: the mode switch, the live readout and
 * the exit control (#3696).
 *
 * Separate from the in-scene `MeasureTool` because this half is HTML. It also
 * keeps the readout selectable, which a troika label in the canvas is not, so a
 * number can be copied out into a slicer or a caliper log.
 *
 * Mirrors `ColorToolOverlay`'s banner deliberately: both are exclusive preview
 * tools, and reading as the same kind of thing is the point.
 */

import { Button, IconButton, XIcon } from '@/design-system';
import { cn } from '@/design-system/cn';
import { useTranslation } from '@/i18n';
import { useMeasureUnit } from '@/shared/hooks/useMeasureUnit';
import { useResponsive } from '@/shared/hooks/useResponsive';
import { getSegmentClass } from '@/shared/components/segmentedControlClasses';
import { DoneButton } from '@/shared/components/preview/bars/DoneButton';
import { measureBetween } from '../measure3d';
import type { MeasureControl, MeasureMode } from '../measureControl';

const MODES: readonly MeasureMode[] = ['points', 'thickness'];

/** In a narrow preview the text has a line of its own, under the buttons. */
const TEXT_LINE = '@max-[600px]:order-last @max-[600px]:basis-full @max-[600px]:text-center';

export function MeasureOverlay({
  measure: { active, mode, points, actions },
  docked = false,
}: {
  readonly measure: MeasureControl;
  /** Inside a bar that has a surface of its own. */
  readonly docked?: boolean;
}) {
  const t = useTranslation();
  const { format, symbol, mmTitle } = useMeasureUnit();
  const { isMobile, isTouchDevice } = useResponsive();

  // This banner IS the tool's chrome, including its only Clear control, so it
  // goes when the tool does. Leaving a measurement drawn with no visible way to
  // dismiss it is the trap the store avoids by clearing points on exit.
  if (!active) return null;

  // Length-checked rather than truthiness-checked: index access is typed
  // non-optional here, so `points[1] && ...` reads as always true.
  const span = points.length > 1 ? measureBetween(points[0], points[1]) : null;
  const extraHint =
    mode === 'thickness' || isMobile
      ? null
      : points.length === 1
        ? t('binDesigner.measure.hintOrbit')
        : isTouchDevice
          ? null
          : t('binDesigner.measure.hintShift');

  return (
    <div
      className={cn(
        'pointer-events-auto flex items-center justify-center gap-x-3 gap-y-1 text-xs font-medium text-content @max-[600px]:flex-wrap',
        !docked &&
          'rounded-3xl border border-accent/30 bg-surface-elevated/95 px-4 py-2 shadow-lg backdrop-blur'
      )}
    >
      <div
        role="group"
        aria-label={t('binDesigner.measure.mode')}
        className="inline-flex shrink-0 gap-0.5 rounded-full bg-surface p-0.5"
      >
        {MODES.map((m) => (
          <Button
            key={m}
            type="button"
            variant="ghost"
            size="sm"
            touchTarget={false}
            onClick={() => actions.setMode(m)}
            aria-pressed={m === mode}
            className={`whitespace-nowrap px-2 py-0.5 text-label leading-none ${getSegmentClass(m === mode)}`}
          >
            {m === 'points'
              ? t('binDesigner.measure.modePoints')
              : t('binDesigner.measure.modeThickness')}
          </Button>
        ))}
      </div>

      {span ? (
        <span className={`tabular-nums select-text ${TEXT_LINE}`} title={mmTitle(span.distance)}>
          {mode === 'thickness'
            ? t('binDesigner.measure.thicknessValue', {
                value: format(span.distance),
                unit: symbol,
              })
            : t('binDesigner.measure.distanceValue', {
                value: format(span.distance),
                unit: symbol,
              })}
        </span>
      ) : (
        <span className={`text-content-tertiary ${TEXT_LINE}`}>
          {mode === 'thickness'
            ? t('binDesigner.measure.hintThickness')
            : points.length === 1
              ? t('binDesigner.measure.hintSecond')
              : t('binDesigner.measure.hintFirst')}
          {extraHint && ` ${extraHint}`}
        </span>
      )}

      {span && mode === 'points' && (
        <span
          className={`hidden tabular-nums text-content-tertiary select-text sm:inline ${TEXT_LINE}`}
          title={mmTitle(span.dx, span.dy, span.dz)}
        >
          {t('binDesigner.measure.deltas', {
            dx: format(span.dx),
            dy: format(span.dy),
            dz: format(span.dz),
            unit: symbol,
          })}
        </span>
      )}

      {points.length > 0 && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          touchTarget={false}
          onClick={actions.clear}
          className="px-1 text-label font-normal text-content-tertiary hover:text-content"
        >
          {t('binDesigner.measure.clear')}
        </Button>
      )}

      {docked ? (
        <DoneButton onClick={() => actions.setActive(false)} />
      ) : (
        <IconButton
          variant="ghost"
          size="sm"
          touchTarget={false}
          type="button"
          onClick={() => actions.setActive(false)}
          className="-mr-1 h-6 w-6 rounded-full text-content-tertiary hover:bg-surface-hover hover:text-content"
          aria-label={t('binDesigner.measure.exit')}
        >
          <XIcon size="sm" />
        </IconButton>
      )}
    </div>
  );
}
