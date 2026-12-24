import { cn } from '@/design-system';

export function CopySettingsIcon({ className }: { readonly className?: string }) {
  return (
    <svg
      className={cn('h-4 w-4 flex-shrink-0', className)}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      aria-hidden="true"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M4 6h5m4 0h7M4 12h9m-9 6h5M9 4v4m4 9h8m0 0l-3-3m3 3l-3 3"
      />
    </svg>
  );
}
