import { useEffect, useRef } from 'react';
import { Alert, Button } from '@/design-system';

interface ExportWayOut {
  readonly label: string;
  /** Null while the action takes no click, as when its answer is on the way. */
  readonly onClick: (() => void) | null;
  readonly primary?: boolean;
  readonly busy?: boolean;
}

interface ExportBlocked {
  /** What is missing. */
  readonly message: string;
  readonly hint?: string;
  /** What the person can do about it from here. */
  readonly actions?: readonly ExportWayOut[];
}

/** `waiting` means that the download turns on by itself, so nothing is asked of the person. */
export type ExportNotReady = 'waiting' | ExportBlocked;

/** Says at the top of the export window why there is no file yet, with the way out. */
export function ExportNotReadyNotice({ message, hint, actions = [] }: ExportBlocked) {
  const box = useRef<HTMLDivElement>(null);
  // A pressed button can go with the notice, and the keyboard must stay in the window.
  useEffect(() => {
    const dialog = box.current?.closest<HTMLElement>('[role="dialog"]');
    return () => {
      if (document.activeElement === document.body) dialog?.focus({ preventScroll: true });
    };
  }, []);

  return (
    <Alert ref={box} intent="warning" size="md" className="mb-4">
      <p>{message}</p>
      {hint && <p className="mt-1 text-xs text-content-secondary">{hint}</p>}
      {actions.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-2">
          {actions.map(({ label, onClick, primary, busy }) => (
            <Button
              key={label}
              size="sm"
              variant={primary ? 'primary' : 'secondary'}
              className="pointer-coarse:min-h-[44px]"
              disabled={onClick === null}
              loading={busy}
              onClick={() => onClick?.()}
            >
              {label}
            </Button>
          ))}
        </div>
      )}
    </Alert>
  );
}
