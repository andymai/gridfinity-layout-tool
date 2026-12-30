import { create } from 'zustand';

export type ToastType = 'success' | 'error' | 'info';

export interface ToastAction {
  label: string;
  onClick: () => void | Promise<void>;
}

export interface Toast {
  id: string;
  message: string;
  type: ToastType;
  duration: number; // in ms, 0 = no auto-dismiss
  createdAt: number;
  action?: ToastAction;
  /**
   * Optional second action shown next to the primary action. Used by
   * surfaces that need both a recover (e.g. Retry) and an escalate
   * (e.g. Report issue) affordance. Renders only when `action` is also set.
   */
  secondaryAction?: ToastAction;
  /** A new toast with the same key replaces this one instead of stacking. */
  key?: string;
  /**
   * Its action holds the only copy of something, so newer toasts never push it
   * out. Needs a duration: these toasts can pass the limit until they time out.
   */
  holdsOnlyCopy?: boolean;
}

interface AddToastOptions {
  message: string;
  type: ToastType;
  duration?: number;
  action?: ToastAction;
  secondaryAction?: ToastAction;
  key?: string;
  holdsOnlyCopy?: boolean;
}

interface ToastState {
  toasts: Toast[];
  /**
   * Add a toast notification.
   * @param options - Toast options object OR legacy (message, type, duration) args
   */
  addToast: ((options: AddToastOptions) => void) &
    ((message: string, type: ToastType, duration?: number) => void);
  removeToast: (id: string) => void;
}

const DEFAULT_DURATION = 5000;
const MAX_TOASTS = 3;

export const INITIAL_TOAST_STATE = {
  toasts: [] as Toast[],
} as const;

/**
 * How long a toast keeps its place when there are too many. One with no timeout
 * waits on the user, and its action can hold work that nothing else keeps.
 */
function staying({ duration, action }: Toast): number {
  if (duration !== 0) return 0;
  return action ? 2 : 1;
}

/** Toast store — manages the notification queue displayed at the bottom of the screen. */
export const useToastStore = create<ToastState>((set) => ({
  ...INITIAL_TOAST_STATE,

  addToast: (
    messageOrOptions: string | AddToastOptions,
    type?: ToastType,
    duration: number = DEFAULT_DURATION
  ) => {
    // Support both new object API and legacy positional args
    const options: AddToastOptions =
      typeof messageOrOptions === 'string'
        ? { message: messageOrOptions, type: type ?? 'info', duration }
        : messageOrOptions;

    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    const newToast: Toast = {
      id,
      message: options.message,
      type: options.type,
      duration: options.duration ?? DEFAULT_DURATION,
      createdAt: Date.now(),
      action: options.action,
      secondaryAction: options.secondaryAction,
      key: options.key,
      holdsOnlyCopy: options.holdsOnlyCopy,
    };

    set((state) => {
      const all = [
        ...state.toasts.filter((toast) => newToast.key === undefined || toast.key !== newToast.key),
        newToast,
      ];
      let updated = all.filter((toast) => !toast.holdsOnlyCopy);

      while (updated.length > MAX_TOASTS) {
        const lowest = Math.min(...updated.map(staying));
        const dropped = updated.findIndex((toast) => staying(toast) === lowest);
        // Nobody has read the newest yet, so it shows beside three that stay.
        if (dropped === MAX_TOASTS && updated.length === MAX_TOASTS + 1) break;
        updated = updated.filter((_, index) => index !== dropped);
      }

      return { toasts: all.filter((toast) => toast.holdsOnlyCopy || updated.includes(toast)) };
    });
  },

  removeToast: (id) => {
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id),
    }));
  },
}));
