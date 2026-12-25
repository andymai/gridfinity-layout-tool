import type { ReactNode } from 'react';
import { Button } from '@/design-system';
import { XIcon } from '@/design-system/Icon';

interface HintCardProps {
  readonly children: ReactNode;
  /** For a hint whose text is in pieces. */
  readonly label?: string;
  readonly closeLabel: string;
  readonly onClose: () => void;
}

/**
 * A one-time hint over the tools of a 3D preview. Under two rows of buttons, a short screen has no
 * room for it.
 */
export function HintCard({ children, label, closeLabel, onClose }: HintCardProps) {
  return (
    <div
      role="status"
      aria-label={label}
      className="pointer-events-auto flex items-center gap-1 rounded-lg border border-stroke-subtle bg-surface-elevated p-1 pl-3 text-label text-content shadow-lg [@media(max-height:600px)]:[:has([data-second-row])_&]:hidden"
    >
      {children}
      <Button
        iconOnly
        variant="ghost"
        size="sm"
        touchTarget={false}
        aria-label={closeLabel}
        className="h-7 w-7 shrink-0 rounded-md p-0 text-content-tertiary pointer-coarse:h-11 pointer-coarse:w-11"
        onClick={onClose}
      >
        <XIcon size="xs" />
      </Button>
    </div>
  );
}
