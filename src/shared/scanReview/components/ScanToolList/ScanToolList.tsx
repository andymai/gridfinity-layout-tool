import { useState } from 'react';
import { Button, cn } from '@/design-system';
import { useTranslation } from '@/i18n';
import { useMeasureUnit } from '@/shared/hooks/useMeasureUnit';
import type { Point, SceneShape } from '@/shared/scanTrace';
import { toolSize } from '../../scanFlow';
import { ToolLengthField } from '../ToolLengthField';

interface ScanToolListProps {
  readonly shapes: readonly SceneShape[];
  readonly units: 'mm' | 'px';
  readonly disabled?: boolean;
  readonly onRemove: (index: number) => void;
  /** The tool the reader points at, which the photo draws stronger and with its size. */
  readonly pointed?: number | null;
  readonly onPoint?: (index: number | null) => void;
  /** Sizes every tool from the length the reader knows for one, in millimetres. */
  readonly onSetLength?: (index: number, lengthMm: number) => void;
}

// A row keyed by its tool's outline keeps its state, such as a length being typed, when rows above it go.
const outlineKeys = new WeakMap<readonly Point[], number>();
let nextOutlineKey = 0;
function keyOf(outline: readonly Point[]): number {
  let key = outlineKeys.get(outline);
  if (key === undefined) {
    key = nextOutlineKey++;
    outlineKeys.set(outline, key);
  }
  return key;
}

export function ScanToolList({
  shapes,
  units,
  disabled = false,
  onRemove,
  pointed = null,
  onPoint,
  onSetLength,
}: ScanToolListProps) {
  const t = useTranslation();
  const { readoutValue, symbol, mmTitle } = useMeasureUnit();
  // Held by the tool's outline, so a removal or a new scale cannot move the field to another tool.
  const [editing, setEditing] = useState<readonly Point[] | null>(null);
  return (
    <ol className="flex w-full flex-col divide-y divide-stroke-subtle rounded-lg border border-stroke">
      {shapes.map((shape, i) => {
        const size = units === 'mm' ? toolSize(shape.outputPoints) : null;
        const index = i + 1;
        const open = editing === shape.imagePoints;
        return (
          <li
            key={keyOf(shape.imagePoints)}
            className={cn('flex flex-col', pointed === i && 'bg-surface-hover')}
            // A mouse points by hovering; a finger has no hover, so a touch keeps the row pointed.
            onPointerEnter={(e) => {
              if (e.pointerType === 'mouse') onPoint?.(i);
            }}
            onPointerLeave={(e) => {
              if (e.pointerType === 'mouse') onPoint?.(null);
            }}
            onPointerDown={(e) => {
              if (e.pointerType !== 'mouse') onPoint?.(i);
            }}
            onFocus={() => onPoint?.(i)}
            onBlur={(e) => {
              if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) {
                onPoint?.(null);
              }
            }}
          >
            <div className="flex items-center gap-3 py-1 pl-3 pr-1">
              <span
                aria-hidden="true"
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-semibold text-on-accent"
              >
                {index}
              </span>
              <span className="flex min-w-0 flex-1 flex-col text-sm text-content">
                {t('scan.review.toolLabel', { index })}
                {size && (
                  <span
                    className="whitespace-nowrap text-xs tabular-nums text-content-secondary"
                    title={mmTitle(size.long, size.short)}
                  >
                    {t('binDesigner.cutouts.scanImport.resultSize', {
                      width: readoutValue(size.long),
                      depth: readoutValue(size.short),
                      unit: symbol,
                    })}
                  </span>
                )}
                {shape.underStrip && (
                  <span className="text-xs text-warning">{t('scan.review.underStrip')}</span>
                )}
                {shape.offSheet && (
                  <span className="text-xs text-warning">{t('scan.review.offSheet')}</span>
                )}
              </span>
              {onSetLength && (
                <Button
                  type="button"
                  variant="ghost"
                  size="md"
                  className="px-2"
                  disabled={disabled}
                  aria-expanded={open}
                  onClick={() => setEditing(open ? null : shape.imagePoints)}
                  aria-label={t('scan.review.setLengthTool', { index })}
                >
                  {t('scan.review.setLength')}
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                size="md"
                className="px-2"
                disabled={disabled}
                onClick={() => onRemove(i)}
                aria-label={t('scan.review.removeTool', { index })}
              >
                {t('scan.review.remove')}
              </Button>
            </div>
            {onSetLength && open && (
              <div className="px-3 pb-2">
                <ToolLengthField
                  index={index}
                  currentMm={size?.long ?? null}
                  disabled={disabled}
                  onCancel={() => setEditing(null)}
                  onSet={(mm) => {
                    setEditing(null);
                    onSetLength(i, mm);
                  }}
                />
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
