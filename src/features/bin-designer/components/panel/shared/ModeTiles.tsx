import { useCallback, useRef } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { Button, showLabelProps, useSegmentFit } from '@/design-system';
import type { SegmentMeasurement } from '@/design-system';
import { cn } from '@/design-system/cn';
import { FeatureGate } from '../FeatureGate';
import { COLUMN_CLASS, fitColumns } from './fitColumns';
import type { ColumnCount } from './fitColumns';

export interface ModeTileOption<T extends string> {
  readonly value: T;
  readonly icon: ReactNode;
  readonly label: string;
  readonly caption: string;
  readonly tip?: ReactNode;
  /** Why the mode cannot be chosen. Disables the tile and is its tooltip. */
  readonly disabledReason?: string;
}

interface ModeTilesProps<T extends string> {
  readonly ariaLabel: string;
  readonly value: T;
  readonly onChange: (value: T) => void;
  readonly options: readonly ModeTileOption<T>[];
  /** A ceiling: the tiles drop to fewer columns when a name would not fit on one line. */
  readonly columns?: 2 | 3;
  /** The chosen mode's own controls. */
  readonly children?: ReactNode;
  /** Shown after the chosen mode's controls and never gated, for an action that leaves the mode. */
  readonly ungated?: ReactNode;
}

// The probe cell must carry the tile's horizontal border and padding, so its
// width is what a stacked tile needs to hold the name on one line.
const TILE_INSET = 'border px-1.5';
const TILE_NAME = 'text-label font-medium leading-tight';

const TILE_ON = 'border-accent bg-accent/10 text-content';
const TILE_OFF =
  'border-stroke-subtle bg-surface-elevated text-content-secondary hover:bg-surface-hover hover:text-content';

export function ModeTiles<T extends string>({
  ariaLabel,
  value,
  onChange,
  options,
  columns = 3,
  children,
  ungated,
}: ModeTilesProps<T>) {
  const tiles = useRef<Partial<Record<string, HTMLButtonElement | null>>>({});
  const fit = useCallback(
    (measurement: SegmentMeasurement) => fitColumns(measurement, columns),
    [columns]
  );
  const { groupRef, probeRef, layout: fitted } = useSegmentFit<ColumnCount>(columns, fit);
  const columnCount = Math.min(fitted, columns) as ColumnCount;
  const inRow = columnCount === 1;
  const chosen = options.find((option) => option.value === value);
  const choosable = options.filter((option) => option.disabledReason === undefined);
  const blockedReason = chosen?.disabledReason;
  // A disabled tile takes no focus, so a blocked mode passes the group's tab
  // stop to the first mode that can be chosen, or Tab would skip the picker.
  const tabStop = blockedReason === undefined ? value : choosable[0]?.value;
  // Re-picking the chosen mode would still be a store write: an undo entry
  // that changes nothing, and a cleared redo stack.
  const choose = (next: T): void => {
    if (next !== value) onChange(next);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const step =
      event.key === 'ArrowRight' || event.key === 'ArrowDown'
        ? 1
        : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
          ? -1
          : 0;
    if (step === 0 || choosable.length === 0) return;
    event.preventDefault();
    const index = choosable.findIndex((option) => option.value === value);
    const next =
      index < 0
        ? choosable[step > 0 ? 0 : choosable.length - 1]
        : choosable[(index + step + choosable.length) % choosable.length];
    choose(next.value);
    tiles.current[next.value]?.focus();
  };

  return (
    <div className="space-y-2">
      <div
        ref={groupRef}
        role="radiogroup"
        aria-label={ariaLabel}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        className={cn('relative grid gap-1.5', COLUMN_CLASS[columnCount])}
      >
        {/* Zero-size overflow-hidden wrapper: the probe's natural width must not
            reach an ancestor's scrollable overflow. */}
        <div
          aria-hidden="true"
          className="pointer-events-none invisible absolute top-0 left-0 h-0 w-0 overflow-hidden"
        >
          <div ref={probeRef} data-measure="" className="inline-flex w-max whitespace-nowrap">
            {options.map((option) => (
              <span
                key={option.value}
                className={cn('shrink-0 whitespace-nowrap', TILE_INSET, TILE_NAME)}
              >
                {option.label}
              </span>
            ))}
          </div>
        </div>
        {options.map((option) => {
          const isOn = option.value === value;
          return (
            <Button
              key={option.value}
              ref={(element: HTMLButtonElement | null) => {
                tiles.current[option.value] = element;
              }}
              variant="ghost"
              type="button"
              role="radio"
              aria-checked={isOn}
              tabIndex={option.value === tabStop ? 0 : -1}
              disabled={option.disabledReason !== undefined}
              title={option.disabledReason}
              onClick={() => choose(option.value)}
              {...showLabelProps(option.label, 'row')}
              // A disabled Button drops pointer events, which would also drop
              // the hover that shows an unchosen mode's reason in its title.
              className={cn(
                'flex h-auto min-w-0 rounded-lg py-2 font-normal transition-colors disabled:pointer-events-auto disabled:cursor-not-allowed disabled:opacity-50',
                TILE_INSET,
                inRow
                  ? 'flex-row items-center justify-start gap-2 text-left'
                  : 'flex-col items-center justify-start gap-1 text-center',
                isOn ? TILE_ON : TILE_OFF
              )}
            >
              {option.icon}
              <span className={TILE_NAME}>{option.label}</span>
            </Button>
          );
        })}
      </div>
      {chosen && (
        <div className="flex items-start gap-1.5">
          <p className="text-label leading-relaxed text-content-tertiary">
            {blockedReason ?? chosen.caption}
          </p>
          {blockedReason === undefined && chosen.tip}
        </div>
      )}
      {blockedReason === undefined ? (
        children
      ) : (
        <FeatureGate disabled reason={blockedReason}>
          {children}
        </FeatureGate>
      )}
      {ungated}
    </div>
  );
}
