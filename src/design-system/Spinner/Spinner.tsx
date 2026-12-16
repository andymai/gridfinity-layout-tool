import { forwardRef } from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../cn';

const spinnerVariants = cva(
  [
    'inline-block',
    'animate-spin',
    'rounded-full',
    'border-2',
    'border-current',
    'border-t-transparent',
  ],
  {
    variants: {
      size: {
        sm: 'w-4 h-4',
        md: 'w-5 h-5',
        lg: 'w-6 h-6',
      },
    },
    defaultVariants: {
      size: 'md',
    },
  }
);

export interface SpinnerProps
  extends React.HTMLAttributes<HTMLSpanElement>, VariantProps<typeof spinnerVariants> {
  /**
   * A translated label for screen readers. Leave it out beside text that already says
   * what is going on, or on a control with `aria-busy`: the spinner is then hidden from them.
   */
  label?: string;
}

/**
 * Animated loading indicator.
 *
 * @example
 * <Spinner size="lg" label={t('common.loading')} />
 *
 * @example
 * <p role="status">
 *   <Spinner size="sm" /> {t('scan.processing')}
 * </p>
 */
export const Spinner = forwardRef<HTMLSpanElement, SpinnerProps>(
  ({ size, label, className, ...props }, ref) => {
    return (
      <span
        ref={ref}
        {...(label === undefined
          ? { 'aria-hidden': true }
          : { role: 'status', 'aria-label': label })}
        className={cn(spinnerVariants({ size }), className)}
        {...props}
      >
        {label !== undefined && <span className="sr-only">{label}</span>}
      </span>
    );
  }
);

Spinner.displayName = 'Spinner';
