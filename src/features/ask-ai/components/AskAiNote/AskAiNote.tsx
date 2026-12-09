import type { ReactNode } from 'react';
import { cn } from '@/design-system';
import { AskAiGlyph } from '../AskAiGlyph';

const INFO = ['M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2z', 'M8 7.2v3.6M8 5h.01'];

export interface AskAiNoteProps {
  readonly id?: string;
  readonly className?: string;
  readonly children: ReactNode;
}

export function AskAiNote({ id, className, children }: AskAiNoteProps) {
  return (
    <p
      id={id}
      className={cn(
        'flex items-start gap-2 rounded-lg bg-surface-elevated px-2.5 py-2 text-xs leading-4 text-content-secondary',
        className
      )}
    >
      <AskAiGlyph paths={INFO} className="mt-px h-3.5 w-3.5 flex-none text-content-tertiary" />
      {children}
    </p>
  );
}
