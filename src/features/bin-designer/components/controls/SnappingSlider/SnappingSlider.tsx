/**
 * Slider control that snaps to discrete preset values with magnetic behavior.
 *
 * Features:
 * - Magnetic snap: thumb gets pulled to nearest preset when close
 * - Tick marks below track (labels shown only for key values to reduce crowding)
 * - Help text that updates based on current selection
 * - Optional default value marker
 * - Touch-friendly with adequate target sizes
 */

import { useId, useCallback, useMemo, useRef, useState } from 'react';
import { useTranslation } from '@/i18n';
import { Button } from '@/design-system';
import { SliderThumb } from '@/design-system/Slider';

export interface SnappingSliderOption {
  /** The numeric value */
  value: number;
  /** Description shown below slider when this value is selected */
  description: string;
}

interface SnappingSliderProps {
  /** Display label */
  label: string;
  /** Current value */
  value: number;
  /** Called when value changes */
  onChange: (value: number) => void;
  /** Available options with descriptions */
  options: readonly SnappingSliderOption[];
  /** Default value to highlight with a marker */
  defaultValue?: number;
  /** Unit suffix (e.g., 'mm') */
  unit?: string;
  /** Whether the control is disabled */
  disabled?: boolean;
  /** Optional tip shown below the description */
  tip?: string;
  /** Same distance between all stops, for a list whose steps grow along the way. */
  evenStops?: boolean;
}

/**
 * Stops sit this far in from each edge of the slider, so the thumb and the
 * end labels, centred on the first and last stop, stay inside the slider's box.
 * It must stay at least half the thumb's width.
 */
const STOP_INSET_PX = 12;

function stopLeft(pct: number): string {
  return `calc(${STOP_INSET_PX}px + (100% - ${STOP_INSET_PX * 2}px) * ${pct / 100})`;
}

// A label wider than twice the inset would still overhang the edge when
// centred, so the end labels only shift as far as the edge allows. The 12px in
// these classes is STOP_INSET_PX: Tailwind only generates literal class names.
const FIRST_LABEL_SHIFT = 'translate-x-[max(-50%,-12px)]';
const LAST_LABEL_SHIFT = 'translate-x-[min(-50%,calc(12px_-_100%))]';
const LABEL_SHIFT = '-translate-x-1/2';

/**
 * Pick which stops get a printed label, spacing them so they cannot collide.
 * Positions are percentages of the track, and the gap is derived from the
 * widest label against the narrowest track the sidebar ever gets (~200px), so
 * the same rule holds for millimetre stops and percentage stops alike.
 */
function pickLabelledValues(
  values: number[],
  active: number,
  positionOf: (v: number) => number
): Set<number> {
  if (values.length === 0) return new Set();

  const widestLabel = Math.max(...values.map((v) => String(v).length));
  const minGapPct = ((widestLabel * 7 + 10) / 200) * 100;

  const chosen: number[] = [];
  const clears = (v: number) =>
    chosen.every((c) => Math.abs(positionOf(v) - positionOf(c)) >= minGapPct);
  const take = (v: number | undefined) => {
    if (v !== undefined && !chosen.includes(v) && clears(v)) chosen.push(v);
  };

  // The selected stop outranks the ends: it is the one the reader is looking
  // for, and the thumb already marks where it sits.
  take(values.find((v) => Math.abs(v - active) < 0.001));
  take(values[0]);
  take(values[values.length - 1]);
  for (const v of values) take(v);

  return new Set(chosen);
}

export function SnappingSlider({
  label,
  value,
  onChange,
  options,
  defaultValue,
  unit = 'mm',
  disabled = false,
  tip,
  evenStops = false,
}: SnappingSliderProps) {
  const t = useTranslation();
  const id = useId();
  const trackRef = useRef<HTMLDivElement>(null);

  // Track dragging state for smooth feedback
  const [isDragging, setIsDragging] = useState(false);
  const [dragValue, setDragValue] = useState(value);

  // Sort options to ensure correct positioning and keyboard navigation
  const values = useMemo(() => [...options].map((o) => o.value).sort((a, b) => a - b), [options]);
  const min = values[0] ?? 0;
  const max = values[values.length - 1] ?? 0;
  const range = max - min;

  // Find nearest option to a given value
  const findNearest = useCallback(
    (target: number): number => {
      let nearest = values[0];
      let minDist = Math.abs(target - nearest);
      for (const v of values) {
        const dist = Math.abs(target - v);
        if (dist < minDist) {
          minDist = dist;
          nearest = v;
        }
      }
      return nearest;
    },
    [values]
  );

  // Get description for current value (or drag preview)
  const displayValue = isDragging ? findNearest(dragValue) : value;
  const currentDescription = useMemo(() => {
    const option = options.find((o) => Math.abs(o.value - displayValue) < 0.001);
    return option?.description ?? '';
  }, [options, displayValue]);

  // Calculate position percentage for a value (guard against empty options)
  const getPosition = useCallback(
    (v: number): number => {
      if (range === 0) return 0;
      if (!evenStops) return ((v - min) / range) * 100;
      const reached = values.findIndex((stop) => stop >= v);
      const next = reached === -1 ? values.length - 1 : Math.max(1, reached);
      const from = values[next - 1];
      return ((next - 1 + (v - from) / (values[next] - from)) / (values.length - 1)) * 100;
    },
    [min, range, evenStops, values]
  );

  // The visual position - follows drag smoothly, snaps when not dragging
  const thumbPosition = isDragging ? dragValue : value;

  // Convert pointer position to value
  const pointerToValue = useCallback(
    (clientX: number): number => {
      if (!trackRef.current) return value;
      const rect = trackRef.current.getBoundingClientRect();
      const span = rect.width - STOP_INSET_PX * 2;
      if (span <= 0) return value;
      const percent = Math.max(0, Math.min(1, (clientX - rect.left - STOP_INSET_PX) / span));
      if (!evenStops) return min + percent * range;
      const at = percent * (values.length - 1);
      const last = Math.min(Math.floor(at), values.length - 2);
      return values[last] + (at - last) * (values[last + 1] - values[last]);
    },
    [min, range, value, evenStops, values]
  );

  // Handle pointer down - start dragging
  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (disabled) return;
      e.preventDefault();
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
      const rawValue = pointerToValue(e.clientX);
      setDragValue(rawValue);
      setIsDragging(true);
    },
    [disabled, pointerToValue]
  );

  // Handle pointer move - update drag position
  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!isDragging) return;
      const rawValue = pointerToValue(e.clientX);
      setDragValue(rawValue);
    },
    [isDragging, pointerToValue]
  );

  // Handle pointer up - snap and commit
  const handlePointerUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!isDragging) return;
      (e.target as HTMLElement).releasePointerCapture(e.pointerId);
      const nearest = findNearest(dragValue);
      onChange(nearest);
      setIsDragging(false);
    },
    [isDragging, dragValue, findNearest, onChange]
  );

  // Handle keyboard on hidden input for accessibility
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (disabled) return;
      // A stored value can lie between two stops. Each arrow then goes to the
      // neighbour on its own side.
      const nextAbove = values.findIndex((v) => v > value + 0.001);
      const nextBelow = values.findLastIndex((v) => v < value - 0.001);
      let newIndex: number;

      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
        e.preventDefault();
        newIndex = nextAbove === -1 ? values.length - 1 : nextAbove;
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
        e.preventDefault();
        newIndex = Math.max(nextBelow, 0);
      } else if (e.key === 'Home') {
        e.preventDefault();
        newIndex = 0;
      } else if (e.key === 'End') {
        e.preventDefault();
        newIndex = values.length - 1;
      } else {
        return;
      }

      if (Math.abs(values[newIndex] - value) >= 0.001) {
        onChange(values[newIndex]);
      }
    },
    [disabled, values, value, onChange]
  );

  const labelledValues = useMemo(
    () => pickLabelledValues(values, value, getPosition),
    [values, value, getPosition]
  );

  const handleTickClick = useCallback(
    (tickValue: number) => {
      if (!disabled) {
        onChange(tickValue);
      }
    },
    [disabled, onChange]
  );

  const descriptionId = `${id}-description`;

  return (
    <div className={disabled ? 'opacity-50' : ''}>
      {/* Label row with prominent value */}
      <div className="mb-3 flex items-center justify-between">
        <label htmlFor={id} className="text-xs text-content-secondary">
          {label}
        </label>
        <span
          className={`rounded px-2 py-0.5 text-sm font-semibold tabular-nums transition-colors ${
            isDragging ? 'bg-accent/20 text-accent' : 'bg-surface-secondary text-content'
          }`}
        >
          {displayValue} {unit}
        </span>
      </div>

      <div className="relative">
        <div
          ref={trackRef}
          data-testid="snapping-slider-track"
          className="relative h-8 cursor-pointer touch-none"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        >
          <div className="absolute top-1/2 left-3 right-3 h-2 -translate-y-1/2 rounded-full bg-stroke-subtle" />

          <div
            className="absolute top-1/2 left-3 h-2 -translate-y-1/2 rounded-full bg-accent"
            style={{
              width: `calc((100% - ${STOP_INSET_PX * 2}px) * ${getPosition(thumbPosition) / 100})`,
            }}
          />

          {/* Tick marks at snap points */}
          {options.map((option) => {
            const isActive = Math.abs(option.value - value) < 0.001;
            const isBehindThumb = option.value <= thumbPosition;
            // Ticks on the filled track need to contrast with accent color
            /* eslint-disable i18next/no-literal-string -- CSS class names, not user-facing text */
            const tickColor = isActive
              ? 'bg-accent'
              : isBehindThumb
                ? 'bg-surface'
                : 'bg-content-secondary';
            /* eslint-enable i18next/no-literal-string */
            return (
              <div
                key={option.value}
                className={`absolute top-1/2 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded-full ${
                  isActive ? 'h-4' : 'h-3'
                } ${tickColor}`}
                style={{ left: stopLeft(getPosition(option.value)) }}
              />
            );
          })}

          {/* Default value marker (subtle ring) */}
          {defaultValue !== undefined && (
            <div
              className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-dashed border-content-tertiary opacity-40"
              style={{ left: stopLeft(getPosition(defaultValue)) }}
              title={t('snappingSlider.default')}
            />
          )}

          {/* Hidden input for keyboard accessibility */}
          <input
            id={id}
            type="range"
            value={value}
            onChange={() => {}} // Handled by pointer events
            onKeyDown={handleKeyDown}
            min={min}
            max={max}
            step={0.01}
            disabled={disabled}
            className="peer absolute inset-0 h-full w-full cursor-pointer opacity-0"
            aria-label={label}
            aria-valuetext={`${displayValue} ${unit}`}
            aria-describedby={descriptionId}
            tabIndex={0}
          />

          {/* Visual thumb - larger for touch, follows drag smoothly */}
          <SliderThumb
            dragging={isDragging}
            className="top-1/2 -translate-x-1/2 -translate-y-1/2"
            style={{ left: stopLeft(getPosition(thumbPosition)) }}
          />
        </div>

        <div className="relative mt-1 h-9">
          {options.map((option) => {
            const isActive = Math.abs(option.value - value) < 0.001;
            if (!labelledValues.has(option.value)) return null;
            const shift =
              option.value === min
                ? FIRST_LABEL_SHIFT
                : option.value === max
                  ? LAST_LABEL_SHIFT
                  : LABEL_SHIFT;
            return (
              <Button
                key={option.value}
                type="button"
                variant="ghost"
                onClick={() => handleTickClick(option.value)}
                disabled={disabled}
                className={`absolute ${shift} min-h-[36px] flex items-end pb-0.5 rounded-none px-0 hover:bg-transparent text-label tabular-nums transition-colors ${
                  disabled ? 'cursor-not-allowed' : 'cursor-pointer hover:text-content'
                } ${isActive ? 'font-semibold text-accent' : 'text-content-tertiary'}`}
                style={{ left: stopLeft(getPosition(option.value)) }}
                aria-label={t('snappingSlider.select', { value: option.value, unit })}
              >
                {option.value}
              </Button>
            );
          })}
        </div>
      </div>

      {/* Help text */}
      <p id={descriptionId} className="mt-2 text-xs text-content-secondary" aria-live="polite">
        {currentDescription}
      </p>

      {/* Optional tip */}
      {tip && <p className="mt-1 text-micro text-content-tertiary">{tip}</p>}
    </div>
  );
}
