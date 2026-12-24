import { forwardRef } from 'react';
import type { ReactNode } from 'react';
import { cva } from 'class-variance-authority';
import { cn } from '../cn';
import { intentBackgrounds, intentText } from '../variants';

const badgeVariants = cva(
  ['inline-flex items-center gap-1', 'font-medium leading-none whitespace-nowrap'],
  {
    variants: {
      tone: {
        // Secondary, not tertiary: tertiary is the 4.5:1 token against the base
        // surface, and surface-hover is lighter, so the pair measured 4.22:1.
        neutral: ['bg-surface-hover', 'text-content-secondary'],
        accent: ['bg-accent', 'text-on-accent'],
        success: [intentBackgrounds.success, intentText.success],
        warning: [intentBackgrounds.warning, intentText.warning],
        error: [intentBackgrounds.error, intentText.error],
        info: [intentBackgrounds.info, intentText.info],
        overlay: ['bg-black/70', 'text-white'],
      },
      shape: {
        rounded: 'rounded-md',
        pill: 'rounded-full',
      },
      size: {
        sm: ['text-micro', 'px-1.5', 'py-0.5'],
        md: ['text-xs', 'px-2', 'py-0.5'],
      },
    },
    defaultVariants: {
      tone: 'neutral',
      shape: 'rounded',
      size: 'sm',
    },
  }
);

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  /**
   * Visual tone of the badge.
   * - neutral: counts and quiet metadata
   * - accent: active/selected chips
   * - success/warning/error/info: feedback and status chips
   * - overlay: badges layered over thumbnails or imagery
   *
   * @default 'neutral'
   */
  tone?: 'neutral' | 'accent' | 'success' | 'warning' | 'error' | 'info' | 'overlay';

  /**
   * Corner shape. 'rounded' for status chips, 'pill' for count and tag pills.
   *
   * @default 'rounded'
   */
  shape?: 'rounded' | 'pill';

  /**
   * Text scale and padding.
   *
   * @default 'sm'
   */
  size?: 'sm' | 'md';

  /**
   * Badge content: text, a count string, or a leading swatch/icon node plus text.
   */
  children: ReactNode;
}

/**
 * Compact chip for statuses, counts, tags, and overlay labels.
 *
 * @example
 * // Status chip
 * <Badge tone="info">Experimental</Badge>
 *
 * @example
 * // Count pill
 * <Badge shape="pill" title="3 staged bins">3</Badge>
 *
 * @example
 * // Overlay badge on a thumbnail
 * <Badge tone="overlay" size="md">4 layers</Badge>
 */
export const Badge = forwardRef<HTMLSpanElement, BadgeProps>(
  ({ tone, shape, size, className, children, ...props }, ref) => {
    return (
      <span ref={ref} className={cn(badgeVariants({ tone, shape, size }), className)} {...props}>
        {children}
      </span>
    );
  }
);

Badge.displayName = 'Badge';
