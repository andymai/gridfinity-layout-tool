import { forwardRef } from 'react';
import type { ReactNode } from 'react';
import { Button } from '@/design-system';
import { cn } from '@/design-system/cn';

/** `stacked` has its label under the icon, for a phone. `icon` shows it as a tooltip. */
export type BarForm = 'inline' | 'stacked' | 'icon';

/** The surface of a bar over the 3D view. */
export const BAR =
  'flex w-max items-center gap-0.5 rounded-lg border border-stroke-subtle bg-surface-elevated p-1 shadow-lg';

const FORMS: Record<BarForm, string> = {
  inline: 'h-7 gap-1.5 px-2 text-label pointer-coarse:min-h-[44px] pointer-coarse:px-3',
  stacked: 'h-11 min-w-14 flex-col gap-0.5 px-1.5 text-micro',
  icon: 'h-7 w-7 px-0 pointer-coarse:h-11 pointer-coarse:w-11',
};

/** `tool` marks what a click on the model does now, in the color of a selection. */
const TONES = {
  off: 'text-content-secondary hover:bg-surface-hover hover:text-content',
  view: 'bg-content/10 text-content hover:bg-content/15',
  tool: 'bg-info-muted text-info-strong hover:bg-info-muted hover:text-info-strong',
} as const;

interface BarButtonProps {
  readonly form: BarForm;
  readonly icon: ReactNode;
  readonly label: string;
  /** With its shortcut, such as "Cut view (S)". */
  readonly tooltip?: string;
  readonly tone?: keyof typeof TONES;
  readonly pressed?: boolean;
  /** For a button that opens something. */
  readonly expanded?: boolean;
  readonly opensDialog?: boolean;
  readonly onClick: () => void;
}

export const BarButton = forwardRef<HTMLButtonElement, BarButtonProps>(
  (
    { form, icon, label, tooltip, tone = 'off', pressed, expanded, opensDialog = false, onClick },
    ref
  ) => (
    <Button
      ref={ref}
      variant="ghost"
      size="sm"
      touchTarget={false}
      className={cn(
        'shrink-0 whitespace-nowrap font-medium touch-manipulation',
        FORMS[form],
        TONES[tone]
      )}
      onClick={onClick}
      title={tooltip ?? (form === 'icon' ? label : undefined)}
      aria-label={form === 'icon' ? label : undefined}
      aria-pressed={pressed}
      aria-expanded={expanded}
      aria-haspopup={opensDialog ? 'dialog' : undefined}
    >
      {icon}
      {form !== 'icon' && label}
    </Button>
  )
);

BarButton.displayName = 'BarButton';
