import type { KeyboardEvent, ReactNode } from 'react';
import { Checkbox, cn, focusRing } from '@/design-system';

interface TickRowProps {
  readonly label: string;
  readonly describedBy?: string;
  readonly checked: boolean | 'mixed';
  readonly onToggle: () => void;
  readonly className?: string;
  readonly boxClassName?: string;
  readonly children: ReactNode;
}

/** A full-width row that is its own tick box, with the box in front as in a layer list. */
export function TickRow({
  label,
  describedBy,
  checked,
  onToggle,
  className,
  boxClassName,
  children,
}: TickRowProps) {
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== ' ' && event.key !== 'Enter') return;
    event.preventDefault();
    onToggle();
  };
  return (
    <div
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      aria-describedby={describedBy}
      tabIndex={0}
      onClick={onToggle}
      onKeyDown={onKeyDown}
      className={cn(
        'flex cursor-pointer select-none items-center gap-2.5 rounded-md px-2',
        'transition-colors duration-(--motion-fast) hover:bg-surface-hover',
        ...focusRing,
        className
      )}
    >
      <Checkbox
        size="sm"
        checked={checked === true}
        indeterminate={checked === 'mixed'}
        className={boxClassName}
      />
      {children}
    </div>
  );
}
