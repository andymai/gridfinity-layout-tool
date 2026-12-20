/**
 * Nine-point anchor picker.
 *
 * Drawn as the 3x3 grid it represents rather than two dropdowns, because the
 * thing being chosen is a position on a face and a grid is what that looks
 * like. The same control serves every text host, so the mental model is
 * identical whether the user is placing a caption on a wall, a lid or a tab.
 */

import { useRef } from 'react';
import type { KeyboardEvent } from 'react';
import { useTranslation } from '@/i18n';
import { FieldLabel } from '@/shared/components/PanelText';
import { Button } from '@/design-system';
import { cn } from '@/design-system/cn';
import { TEXT_ANCHORS } from '@/features/bin-designer/types';
import type { TextAnchor } from '@/features/bin-designer/types';

/** Row-major 3x3: left and right step one point, up and down step one row. */
const ARROW_STEP: Readonly<Partial<Record<string, number>>> = {
  ArrowLeft: -1,
  ArrowRight: 1,
  ArrowUp: -3,
  ArrowDown: 3,
};

interface AnchorPickerProps {
  readonly value: TextAnchor;
  readonly onChange: (anchor: TextAnchor) => void;
  readonly disabled?: boolean;
  /** The grid's accessible name. */
  readonly label?: string;
  /** A visible caption above the grid. */
  readonly caption?: string;
}

export function AnchorPicker({
  value,
  onChange,
  disabled = false,
  label,
  caption,
}: AnchorPickerProps) {
  const t = useTranslation();
  const groupRef = useRef<HTMLDivElement>(null);
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    const step = ARROW_STEP[event.key];
    if (step === undefined) return;
    event.preventDefault();
    const count = TEXT_ANCHORS.length;
    const from = Math.max(0, TEXT_ANCHORS.indexOf(value));
    const next = TEXT_ANCHORS[(from + step + count) % count];
    onChange(next);
    groupRef.current?.querySelector<HTMLButtonElement>(`[data-anchor="${next}"]`)?.focus();
  };
  const grid = (
    <div
      ref={groupRef}
      role="radiogroup"
      aria-label={label ?? t('binDesigner.type.anchor')}
      className="grid w-fit grid-cols-3 gap-0.5 rounded-md border border-stroke-subtle bg-surface-secondary p-1"
    >
      {TEXT_ANCHORS.map((anchor) => {
        const active = anchor === value;
        return (
          <Button
            key={anchor}
            type="button"
            variant="ghost"
            role="radio"
            aria-checked={active}
            tabIndex={active ? 0 : -1}
            data-anchor={anchor}
            onKeyDown={onKeyDown}
            aria-label={t(`binDesigner.type.anchor.${anchor}`)}
            title={t(`binDesigner.type.anchor.${anchor}`)}
            disabled={disabled}
            onClick={() => {
              if (!active) onChange(anchor);
            }}
            className={cn(
              'flex h-6 w-6 min-w-0 items-center justify-center rounded-sm p-0 transition-colors',
              disabled ? 'cursor-not-allowed opacity-40' : 'hover:bg-surface-hover',
              active && 'bg-accent hover:bg-accent'
            )}
          >
            <span
              className={cn(
                'block h-1.5 w-1.5 rounded-full',
                active ? 'bg-on-accent' : 'bg-content-tertiary'
              )}
              aria-hidden="true"
            />
          </Button>
        );
      })}
    </div>
  );
  if (caption === undefined) return grid;
  return (
    <div>
      <FieldLabel>{caption}</FieldLabel>
      {grid}
    </div>
  );
}
