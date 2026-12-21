import type { ReactNode } from 'react';

/** The bar over one side of the dialog. It stays in view while that side scrolls. */
export function PaneBar({ children }: { readonly children: ReactNode }) {
  return (
    <div className="sticky top-0 z-10 flex h-12 flex-shrink-0 items-center gap-2 border-b border-stroke-subtle bg-surface-secondary px-4 md:px-[var(--space-2xl)]">
      {children}
    </div>
  );
}
