import { Button } from '@/design-system';
import { cn } from '@/design-system/cn';

export function FractionalEdgeToggle({
  axis,
  label,
  value,
  onChange,
  startTitle,
  startLabel,
  endTitle,
  endLabel,
  variant = 'desktop',
}: {
  axis: 'x' | 'y';
  label: string;
  value: 'start' | 'end';
  onChange: (axis: 'x' | 'y', position: 'start' | 'end') => void;
  startTitle: string;
  startLabel: string;
  endTitle: string;
  endLabel: string;
  variant?: 'desktop' | 'mobile';
}) {
  const buttonClass = cn(
    'rounded-none px-2.5 py-1 text-micro font-normal transition-colors focus-visible:ring-2 focus-visible:ring-inset',
    variant === 'mobile' && 'min-h-11 px-4 text-sm'
  );
  const activeClass =
    'bg-accent text-on-accent hover:bg-accent hover:text-on-accent focus-visible:ring-on-accent [--focus-ring:var(--text-on-accent)]';
  const inactiveClass =
    'bg-surface-elevated text-content-tertiary hover:bg-surface-hover focus-visible:ring-accent';

  return (
    <div className="flex items-center justify-between">
      <span className="text-content-tertiary">{label}</span>
      <div className="flex rounded overflow-hidden border border-stroke-subtle">
        <Button
          variant="ghost"
          type="button"
          onClick={() => onChange(axis, 'start')}
          aria-pressed={value === 'start'}
          className={cn(buttonClass, value === 'start' ? activeClass : inactiveClass)}
          title={startTitle}
        >
          {startLabel}
        </Button>
        <Button
          variant="ghost"
          type="button"
          onClick={() => onChange(axis, 'end')}
          aria-pressed={value === 'end'}
          className={cn(
            buttonClass,
            'border-l border-stroke-subtle',
            value === 'end' ? activeClass : inactiveClass
          )}
          title={endTitle}
        >
          {endLabel}
        </Button>
      </div>
    </div>
  );
}
