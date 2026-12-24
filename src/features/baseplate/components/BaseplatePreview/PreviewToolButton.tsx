import type { ReactNode } from 'react';
import { Button, IconButton } from '@/design-system';
import { TOOLBAR_OFF, TOOLBAR_ON } from '@/shared/components/preview/toolbarStyles';

/** `touch` is an icon with room for a finger. */
export type ToolButtonForm = 'labels' | 'icons' | 'touch';

interface PreviewToolButtonProps {
  readonly form: ToolButtonForm;
  readonly icon: ReactNode;
  /** The words beside the icon. */
  readonly text: string;
  /** The key that does the same, shown after the words. */
  readonly shortcut?: string;
  /** What the button does, for a screen reader. */
  readonly name: string;
  readonly tooltip: string;
  readonly onClick: () => void;
  /** Draws the button as on. */
  readonly active?: boolean;
  /** Left out for a button that does one thing and has no state. */
  readonly pressed?: boolean;
  readonly expanded?: boolean;
}

export function PreviewToolButton({
  form,
  icon,
  text,
  shortcut,
  name,
  tooltip,
  onClick,
  active = false,
  pressed,
  expanded,
}: PreviewToolButtonProps) {
  const look = active ? TOOLBAR_ON : TOOLBAR_OFF;
  if (form === 'touch') {
    return (
      <IconButton
        type="button"
        variant="ghost"
        onClick={onClick}
        className={`flex min-h-[44px] min-w-[44px] touch-manipulation items-center justify-center rounded-none p-2 transition-colors ${look}`}
        title={tooltip}
        aria-label={name}
        pressed={pressed}
        aria-expanded={expanded}
      >
        {icon}
      </IconButton>
    );
  }
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      touchTarget={false}
      onClick={onClick}
      className={`flex min-h-[28px] touch-manipulation items-center gap-1 rounded-none px-2.5 py-1.5 text-label font-medium transition-colors ${look}`}
      title={tooltip}
      aria-label={name}
      aria-pressed={pressed}
      aria-expanded={expanded}
    >
      {icon}
      {form === 'labels' && (
        <span className="whitespace-nowrap">
          {text}
          {shortcut && (
            <kbd
              className={`ml-1 text-micro font-normal ${pressed ? 'text-content-secondary' : 'text-content-tertiary'}`}
              aria-hidden="true"
            >
              {shortcut}
            </kbd>
          )}
        </span>
      )}
    </Button>
  );
}
