import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Input, SegmentedControl } from '@/design-system';
import type { SegmentedControlOption } from '@/design-system';
import { PencilIcon } from '@/design-system/Icon';
import { useTranslation } from '@/i18n';
import { clamp as clampRange } from '@/shared/utils/math';
import { formatLength, fromMm, toMm } from '@/shared/utils/lengthUnit';
import type { LengthUnit } from '@/shared/utils/lengthUnit';

interface SwitchedField {
  readonly text: string;
  readonly mm: number;
}

interface SwitchedFields {
  readonly width?: SwitchedField;
  readonly depth?: SwitchedField;
  readonly height?: SwitchedField;
}

interface EditableDimensionsProps {
  /** Total width in mm (grid + padding) when hasPadding, or grid-only mm otherwise. */
  readonly widthMm: number;
  /** Total depth in mm (grid + padding) when hasPadding, or grid-only mm otherwise. */
  readonly depthMm: number;
  /** Optional third (height) value in mm; rendering it adds a third input. */
  readonly heightMm?: number;
  /** False while heightMm only seeds the input, so the text at rest leaves it out. */
  readonly showsHeight?: boolean;
  /** Minimum allowed mm value (derived from GRID_MIN * gridUnitMm). */
  readonly minMm: number;
  /** Maximum allowed mm value (derived from GRID_MAX * gridUnitMm + max padding headroom). */
  readonly maxMm: number;
  /** Height bounds; default to minMm/maxMm when omitted. */
  readonly minHeightMm?: number;
  readonly maxHeightMm?: number;
  /** Called when the user commits new mm values. heightMm rides along only when the height field is shown. */
  readonly onCommit: (widthMm: number, depthMm: number, heightMm?: number) => void;
  /** Extra CSS classes for the outer wrapper. */
  readonly className?: string;
  /** Visual weight. 'primary' (default) matches the section headline; 'secondary' is a smaller/lighter companion to another primary value. */
  readonly variant?: 'primary' | 'secondary';
  /** Accessible label for the editable region. */
  readonly 'aria-label': string;
  /** Accessible label for the width input. */
  readonly widthLabel: string;
  /** Accessible label for the depth input. */
  readonly depthLabel: string;
  /** Accessible label for the height input; required when heightMm is set. */
  readonly heightLabel?: string;
  /** Mount already in edit mode, seeded with the current values. */
  readonly initialEditing?: boolean;
  /** Called when edit mode opens or closes (commit or cancel). */
  readonly onEditingChange?: (editing: boolean) => void;
  /** Unit the values show and are typed in; props and onCommit stay in mm. */
  readonly unit?: LengthUnit;
  /** Symbol shown after the values, in the reader's language. */
  readonly unitSymbol?: string;
  readonly onUnitChange?: (unit: LengthUnit) => void;
}

const orCurrent = (mm: number, current: number): number => (Number.isNaN(mm) ? current : mm);

/**
 * Click-to-edit inline display for measured dimensions.
 *
 * At rest: shows "{width} × {depth} {unit}" as styled text.
 * On click: swaps to number inputs in that unit.
 * Commits on Enter or blur; cancels on Escape.
 */
export function EditableDimensions({
  widthMm,
  depthMm,
  heightMm,
  showsHeight = true,
  minMm,
  maxMm,
  minHeightMm,
  maxHeightMm,
  onCommit,
  className,
  variant = 'primary',
  'aria-label': ariaLabel,
  widthLabel,
  depthLabel,
  heightLabel,
  initialEditing = false,
  onEditingChange,
  unit = 'mm',
  unitSymbol = unit,
  onUnitChange,
}: EditableDimensionsProps) {
  const t = useTranslation();
  const show = useCallback((mm: number) => formatLength(mm, unit), [unit]);
  const restClass =
    variant === 'secondary'
      ? 'text-xs font-normal tabular-nums text-content-secondary'
      : 'text-sm font-semibold tabular-nums text-content';
  const separatorClass =
    variant === 'secondary' ? 'text-xs text-content-tertiary' : 'text-sm text-content-secondary';
  const suffixClass =
    variant === 'secondary'
      ? 'text-xs text-content-secondary'
      : 'text-sm font-semibold text-content';
  // The accent border and ring are kept on the wrapper rather than left to
  // `focus-within`: these only render while editing, and all of them carried
  // the accent at once even though just one holds focus.
  const inputWrapperClass = 'w-14 border-accent ring-1 ring-accent';
  const inputTextClass =
    variant === 'secondary'
      ? 'text-center text-xs tabular-nums'
      : 'text-center text-sm font-semibold tabular-nums';
  const hasHeight = heightMm !== undefined;
  const [editing, setEditing] = useState(initialEditing);
  const [localWidth, setLocalWidth] = useState(() => (initialEditing ? show(widthMm) : ''));
  const [localDepth, setLocalDepth] = useState(() => (initialEditing ? show(depthMm) : ''));
  const [localHeight, setLocalHeight] = useState(() =>
    initialEditing && heightMm !== undefined ? show(heightMm) : ''
  );
  const widthRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const switchedRef = useRef<SwitchedFields>({});

  // When entering edit mode, seed inputs with current rounded values
  const enterEditMode = useCallback(() => {
    switchedRef.current = {};
    setLocalWidth(show(widthMm));
    setLocalDepth(show(depthMm));
    setLocalHeight(heightMm !== undefined ? show(heightMm) : '');
    setEditing(true);
    onEditingChange?.(true);
  }, [widthMm, depthMm, heightMm, onEditingChange, show]);

  const stopEditing = useCallback(() => {
    setEditing(false);
    onEditingChange?.(false);
  }, [onEditingChange]);

  // Focus width input when edit mode activates
  useEffect(() => {
    if (editing) {
      widthRef.current?.select();
    }
  }, [editing]);

  const clamp = useCallback((v: number) => clampRange(v, minMm, maxMm), [minMm, maxMm]);
  const clampHeight = useCallback(
    (v: number) => clampRange(v, minHeightMm ?? minMm, maxHeightMm ?? maxMm),
    [minHeightMm, maxHeightMm, minMm, maxMm]
  );

  const readMm = useCallback(
    (typed: string, current: number | undefined, switched: SwitchedField | undefined): number => {
      if (switched !== undefined && switched.text === typed) {
        return switched.mm;
      }
      const mm = toMm(parseFloat(typed), unit);
      return current !== undefined && show(mm) === show(current) ? current : mm;
    },
    [unit, show]
  );

  const commit = useCallback(() => {
    const switched = switchedRef.current;
    const w = orCurrent(readMm(localWidth, widthMm, switched.width), widthMm);
    const d = orCurrent(readMm(localDepth, depthMm, switched.depth), depthMm);
    const h =
      heightMm === undefined
        ? undefined
        : orCurrent(readMm(localHeight, heightMm, switched.height), heightMm);
    // Committing runs the caller's snap-to-grid, which can drop a baseplate's
    // shape sync, so closing the field with no edit must not commit.
    if (w === widthMm && d === depthMm && h === heightMm) {
      stopEditing();
      return;
    }
    if (h === undefined) {
      onCommit(clamp(w), clamp(d));
    } else {
      onCommit(clamp(w), clamp(d), clampHeight(h));
    }
    stopEditing();
  }, [
    localWidth,
    localDepth,
    localHeight,
    readMm,
    widthMm,
    depthMm,
    heightMm,
    clamp,
    clampHeight,
    onCommit,
    stopEditing,
  ]);

  const cancel = useCallback(() => {
    stopEditing();
  }, [stopEditing]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        commit();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        cancel();
      }
    },
    [commit, cancel]
  );

  // Commit when focus leaves the container entirely
  const handleBlur = useCallback(
    (e: React.FocusEvent) => {
      // relatedTarget is the element receiving focus — if it's still inside our
      // container, the user is tabbing between width/depth inputs, so don't commit yet.
      if (containerRef.current?.contains(e.relatedTarget)) {
        return;
      }
      commit();
    },
    [commit]
  );

  const switchUnit = useCallback(
    (next: LengthUnit) => {
      const switched = switchedRef.current;
      const convert = (
        typed: string,
        currentMm: number | undefined,
        previous: SwitchedField | undefined
      ): SwitchedField | undefined => {
        const mm = readMm(typed, currentMm, previous);
        return Number.isNaN(mm) ? undefined : { text: formatLength(mm, next), mm };
      };
      const width = convert(localWidth, widthMm, switched.width);
      const depth = convert(localDepth, depthMm, switched.depth);
      const height = convert(localHeight, heightMm, switched.height);
      switchedRef.current = { width, depth, height };
      setLocalWidth(width?.text ?? localWidth);
      setLocalDepth(depth?.text ?? localDepth);
      setLocalHeight(height?.text ?? localHeight);
      onUnitChange?.(next);
    },
    [readMm, localWidth, localDepth, localHeight, widthMm, depthMm, heightMm, onUnitChange]
  );

  const keepFieldFocus = useCallback((e: React.MouseEvent) => {
    if (e.target instanceof Element && e.target.closest('[role="radiogroup"]') !== null) {
      e.preventDefault();
    }
  }, []);

  if (editing) {
    const unitOptions: SegmentedControlOption<LengthUnit>[] = [
      { value: 'mm', label: t('units.symbol.mm') },
      { value: 'cm', label: t('units.symbol.cm') },
      { value: 'in', label: t('units.symbol.in') },
    ];
    return (
      // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Safari does not focus a clicked button, so a unit press would blur the field and commit
      <div
        ref={containerRef}
        className={`inline-flex min-w-0 flex-wrap items-baseline justify-center gap-1 ${className ?? ''}`}
        onBlur={handleBlur}
        onMouseDown={keepFieldFocus}
        onKeyDown={handleKeyDown}
        role="group"
        aria-label={ariaLabel}
      >
        <div className="inline-flex min-w-0 items-baseline gap-1">
          <Input
            ref={widthRef}
            type="number"
            inputMode="decimal"
            step={0.1}
            value={localWidth}
            onChange={(e) => setLocalWidth(e.target.value)}
            min={fromMm(minMm, unit)}
            max={fromMm(maxMm, unit)}
            size="sm"
            wrapperClassName={inputWrapperClass}
            className={inputTextClass}
            aria-label={widthLabel}
          />
          <span className={separatorClass}>&times;</span>
          <Input
            type="number"
            inputMode="decimal"
            step={0.1}
            value={localDepth}
            onChange={(e) => setLocalDepth(e.target.value)}
            min={fromMm(minMm, unit)}
            max={fromMm(maxMm, unit)}
            size="sm"
            wrapperClassName={inputWrapperClass}
            className={inputTextClass}
            aria-label={depthLabel}
          />
          {hasHeight && (
            <>
              <span className={separatorClass}>&times;</span>
              <Input
                type="number"
                inputMode="decimal"
                step={0.1}
                value={localHeight}
                onChange={(e) => setLocalHeight(e.target.value)}
                min={fromMm(minHeightMm ?? minMm, unit)}
                max={fromMm(maxHeightMm ?? maxMm, unit)}
                size="sm"
                wrapperClassName={inputWrapperClass}
                className={inputTextClass}
                aria-label={heightLabel}
              />
            </>
          )}
        </div>
        {onUnitChange === undefined ? (
          <span className={suffixClass}>{unitSymbol}</span>
        ) : (
          <SegmentedControl
            size="sm"
            className="shrink-0 self-center"
            options={unitOptions}
            value={unit}
            onChange={switchUnit}
            aria-label={t('settings.measureUnit')}
          />
        )}
      </div>
    );
  }

  const sizes =
    heightMm === undefined || !showsHeight ? [widthMm, depthMm] : [widthMm, depthMm, heightMm];
  const readout = `${sizes.map(show).join(' × ')} ${unitSymbol}`;
  return (
    <Button
      variant="ghost"
      type="button"
      onClick={enterEditMode}
      className={`group inline-flex cursor-pointer items-center gap-1 !px-0 !py-0 underline decoration-dotted decoration-content-tertiary underline-offset-4 hover:bg-transparent hover:text-content-secondary hover:decoration-content-secondary focus-visible:decoration-accent ${restClass} ${className ?? ''}`}
      // The visible size stays in the name, so a voice user can say what they see.
      aria-label={`${ariaLabel} ${readout}`}
    >
      <span>{readout}</span>
      <PencilIcon
        size="xs"
        className="opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
      />
    </Button>
  );
}
