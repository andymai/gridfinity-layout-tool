import { useState, useEffect, useRef, useCallback } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { Button, IconButton } from '@/design-system';
import type { Toast, ToastType } from '@/core/store/toast';
import { useToastStore } from '@/core/store/toast';
import { useResponsive } from '@/shared/hooks';
import { useTranslation } from '@/i18n';

// Animation duration must match CSS in index.css (.toast-exit-*)
const EXIT_ANIMATION_MS = 150;

// The negative margin keeps the toast as tall as with the bare text button.
const ACTION =
  'h-auto justify-start rounded-none px-0 py-0 text-sm font-medium text-current underline underline-offset-2 hover:bg-transparent hover:text-current hover:opacity-100 pointer-coarse:-my-3 pointer-coarse:min-h-[44px] pointer-coarse:min-w-[44px]';

// Icons for each toast type
function SuccessIcon() {
  return (
    <svg
      className="w-5 h-5 flex-shrink-0"
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      aria-hidden="true"
    >
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
    </svg>
  );
}

function ErrorIcon() {
  return (
    <svg
      className="w-5 h-5 flex-shrink-0"
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      aria-hidden="true"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
      />
    </svg>
  );
}

function InfoIcon() {
  return (
    <svg
      className="w-5 h-5 flex-shrink-0"
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      aria-hidden="true"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
      />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
    </svg>
  );
}

// Static style config - defined outside component to avoid recreation
const TYPE_STYLES: Record<ToastType, { bg: string; border: string; progressColor: string }> = {
  error: { bg: 'bg-toast-error', border: 'border-error', progressColor: 'bg-error' },
  success: { bg: 'bg-toast-success', border: 'border-success', progressColor: 'bg-success' },
  info: { bg: 'bg-toast-default', border: 'border-stroke', progressColor: 'bg-content-tertiary' },
};

interface ToastItemProps {
  toast: Toast;
  position: 'top' | 'bottom';
  onRemove: (id: string) => void;
}

function ToastItem({ toast, position, onRemove }: ToastItemProps) {
  const t = useTranslation();
  const [isExiting, setIsExiting] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const isPaused = isHovered || isFocused;
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const remainingRef = useRef(toast.duration);
  const startTimeRef = useRef(0);

  const handleDismiss = useCallback(() => {
    if (isExiting) return;
    setIsExiting(true);
    // Wait for exit animation to complete
    setTimeout(() => onRemove(toast.id), EXIT_ANIMATION_MS);
  }, [isExiting, onRemove, toast.id]);

  // Timer management with pause/resume
  useEffect(() => {
    if (toast.duration === 0) return; // No auto-dismiss

    const startTimer = () => {
      startTimeRef.current = performance.now();
      timerRef.current = setTimeout(handleDismiss, remainingRef.current);
    };

    const pauseTimer = () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
        // Calculate how much time is left
        const elapsed = performance.now() - startTimeRef.current;
        remainingRef.current = Math.max(0, remainingRef.current - elapsed);
      }
    };

    if (isPaused) {
      pauseTimer();
    } else {
      startTimer();
    }

    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
    };
  }, [isPaused, toast.duration, handleDismiss]);

  const style = TYPE_STYLES[toast.type];

  // Animation classes based on position and state
  const animationClass = isExiting
    ? position === 'top'
      ? 'toast-exit-top'
      : 'toast-exit-bottom'
    : position === 'top'
      ? 'toast-enter-top'
      : 'toast-enter-bottom';

  // Icon based on type
  const Icon =
    toast.type === 'error' ? ErrorIcon : toast.type === 'success' ? SuccessIcon : InfoIcon;

  return (
    <div
      className={`
        relative overflow-hidden
        flex items-start gap-3 p-4 pr-10
        rounded-xl border shadow-lg backdrop-blur-sm
        ${style.bg} ${style.border} text-on-dark
        ${animationClass}
      `}
      role={toast.type === 'error' ? 'alert' : 'status'}
      onPointerEnter={(event) => {
        if (event.pointerType !== 'touch') setIsHovered(true);
      }}
      onPointerLeave={(event) => {
        if (event.pointerType !== 'touch') setIsHovered(false);
      }}
      onFocus={() => setIsFocused(true)}
      onBlur={() => setIsFocused(false)}
    >
      {/* Icon */}
      <div className="flex-shrink-0 mt-0.5">
        <Icon />
      </div>

      {/* Message and action */}
      <div className="flex-1 min-w-0">
        <div className="text-sm leading-relaxed whitespace-pre-wrap break-words pr-1">
          {toast.message}
        </div>
        {toast.action && (
          <div className="mt-2 flex items-center gap-3">
            <Button
              variant="ghost"
              onClick={() => {
                void toast.action?.onClick();
                handleDismiss();
              }}
              className={`${ACTION} opacity-90`}
            >
              {toast.action.label}
            </Button>
            {toast.secondaryAction && (
              <Button
                variant="ghost"
                onClick={() => {
                  void toast.secondaryAction?.onClick();
                  handleDismiss();
                }}
                className={`${ACTION} opacity-75`}
              >
                {toast.secondaryAction.label}
              </Button>
            )}
          </div>
        )}
      </div>

      {/* Close button */}
      <IconButton
        variant="ghost"
        size="sm"
        touchTarget={false}
        onClick={handleDismiss}
        className="absolute top-1/2 right-1 -translate-y-1/2 p-2 text-current opacity-60 hover:bg-white/10 hover:text-current hover:opacity-100 focus-visible:opacity-100"
        aria-label={t('toast.dismissNotification')}
      >
        <CloseIcon />
      </IconButton>

      {/* Progress bar */}
      {toast.duration > 0 && (
        <div className="absolute bottom-0 left-0 right-0 h-1 bg-black/20 overflow-hidden">
          <div
            className={`h-full ${style.progressColor} opacity-60`}
            style={{
              animation: `toast-progress ${toast.duration}ms linear forwards`,
              animationPlayState: isPaused ? 'paused' : 'running',
            }}
          />
        </div>
      )}
    </div>
  );
}

export function ToastContainer() {
  const t = useTranslation();
  const { toasts, removeToast } = useToastStore(
    useShallow((state) => ({
      toasts: state.toasts,
      removeToast: state.removeToast,
    }))
  );
  const { isMobile } = useResponsive();

  if (toasts.length === 0) return null;

  // Position: top-center on mobile, bottom-right on tablet/desktop
  const position = isMobile ? 'top' : 'bottom';

  // z-[60] keeps toasts above modal dialogs (Dialog overlay/content sit at
  // z-50/51+, nested confirms higher) so notifications fired from inside a
  // modal — e.g. settings section reset/undo — stay visible.
  const containerClasses = isMobile
    ? // The bar of a shared layout sets --preview-bar, so toasts never cover its buttons.
      'fixed top-0 mt-[var(--preview-bar,0px)] left-0 right-0 z-[60] flex flex-col items-center gap-2 p-3 pt-[max(12px,env(safe-area-inset-top))]'
    : // An open Ask AI panel sets --ask-ai-dock, so toasts never cover its question field.
      'fixed bottom-4 right-[calc(1rem+var(--ask-ai-dock,0px))] z-[60] flex flex-col gap-2';

  const toastWidth = isMobile ? 'w-full max-w-md' : 'w-80';

  return (
    <div
      // The region is wider than its toasts, and a tap beside them belongs to the page.
      className={`pointer-events-none ${containerClasses}`}
      role="region"
      data-dialog-messages=""
      aria-label={t('toast.notifications')}
      aria-live="polite"
    >
      {toasts.map((toast) => (
        <div key={toast.id} className={`pointer-events-auto ${toastWidth}`}>
          <ToastItem toast={toast} position={position} onRemove={removeToast} />
        </div>
      ))}
    </div>
  );
}
