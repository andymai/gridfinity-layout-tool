import { useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { Button, cn } from '@/design-system';
import { useTranslation } from '@/i18n';
import type { SizeSet } from '@/features/bin-designer/batchExport/sizeSet';

const CELL: Readonly<Record<'on' | 'off' | 'blocked', string>> = {
  on: 'bg-accent/65 hover:bg-accent',
  off: 'bg-content/[0.07] hover:bg-content/[0.14]',
  blocked: 'border border-dashed border-stroke-subtle bg-transparent hover:bg-transparent',
};

interface FootprintGridProps {
  readonly set: SizeSet;
  readonly disabled: boolean;
  readonly onFlip: (key: string) => void;
}

/** Width by depth, one cell for each footprint. One tab stop: the arrow keys move in it. */
export function FootprintGrid({ set, disabled, onFlip }: FootprintGridProps) {
  const t = useTranslation();
  const grid = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const { widths, depths, footprints } = set;
  const columns = widths.length;
  const stop = Math.min(active, footprints.length - 1);

  const move = (event: KeyboardEvent): void => {
    const column = stop % columns;
    const targets: Partial<Record<string, number>> = {
      ArrowRight: column < columns - 1 ? stop + 1 : stop,
      ArrowLeft: column > 0 ? stop - 1 : stop,
      ArrowDown: stop + columns < footprints.length ? stop + columns : stop,
      ArrowUp: stop >= columns ? stop - columns : stop,
      Home: stop - column,
      End: stop - column + columns - 1,
    };
    const next = targets[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setActive(next);
    grid.current?.querySelectorAll('button')[next]?.focus();
  };

  return (
    <div className="overflow-x-auto pb-1">
      <div
        ref={grid}
        role="toolbar"
        aria-label={t('binDesigner.sizeSet.footprints')}
        tabIndex={-1}
        onKeyDown={move}
        className="grid w-max gap-0.5"
        style={{ gridTemplateColumns: `1.75rem repeat(${columns}, 1.5rem)`, rowGap: '0.25rem' }}
      >
        <span aria-hidden="true" />
        {widths.map((width) => (
          <span
            key={width}
            aria-hidden="true"
            className="text-center text-micro tabular-nums text-content-tertiary"
          >
            {width}
          </span>
        ))}
        {depths.map((depth, row) => (
          <div key={depth} className="contents">
            <span
              aria-hidden="true"
              className="self-center pr-1.5 text-right text-micro tabular-nums text-content-tertiary"
            >
              {depth}
            </span>
            {footprints.slice(row * columns, (row + 1) * columns).map((footprint, column) => {
              const index = row * columns + column;
              const blocked = footprint.state === 'blocked';
              const size = `${footprint.width} × ${footprint.depth}`;
              const name = blocked ? t('binDesigner.sizeSet.cannotBuild', { size }) : size;
              return (
                <Button
                  key={footprint.key}
                  variant="ghost"
                  aria-label={name}
                  aria-pressed={footprint.state === 'on'}
                  aria-disabled={blocked || disabled || undefined}
                  title={name}
                  tabIndex={index === stop ? 0 : -1}
                  onFocus={() => setActive(index)}
                  onClick={() => {
                    if (!blocked && !disabled) onFlip(footprint.key);
                  }}
                  className={cn(
                    'h-5 w-5 justify-self-center rounded-[3px] p-0',
                    CELL[footprint.state]
                  )}
                />
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
