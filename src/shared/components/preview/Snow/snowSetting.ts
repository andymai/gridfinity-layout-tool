import { useCallback, useSyncExternalStore } from 'react';
import { usePrefersReducedMotion } from '@/shared/hooks/usePrefersReducedMotion';
import { useSnowSeason } from './season';

const KEY = 'gridfinity-preview-snow';

type Choice = 'on' | 'off';

const listeners = new Set<() => void>();
/** Undefined until storage is read. Null while the user made no choice. */
let cached: Choice | null | undefined;
/** Storage did not take the last choice, so only `cached` has it. */
let isUnsaved = false;

function read(): Choice | null {
  try {
    const stored = localStorage.getItem(KEY);
    return stored === 'on' || stored === 'off' ? stored : null;
  } catch {
    return null;
  }
}

function choice(): Choice | null {
  if (cached === undefined) cached = read();
  return cached;
}

const notify = (): void => listeners.forEach((listener) => listener());

function onStorage({ key }: StorageEvent): void {
  if (key !== KEY && key !== null) return;
  isUnsaved = false;
  cached = read();
  notify();
}

function subscribe(listener: () => void): () => void {
  if (listeners.size === 0) {
    window.addEventListener('storage', onStorage);
    // Another tab can change it while nothing here listens.
    if (!isUnsaved) cached = undefined;
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener('storage', onStorage);
  };
}

export function setSnow(on: boolean): void {
  cached = on ? 'on' : 'off';
  try {
    localStorage.setItem(KEY, cached);
    isUnsaved = false;
  } catch {
    isUnsaved = true;
    // Private mode or a full quota: the choice still holds for this session.
  }
  notify();
}

export interface SnowControl {
  readonly on: boolean;
  readonly toggle: () => void;
}

/** Whether it snows in the 3D previews. Null out of season, when nothing offers it. */
export function useSnow(): SnowControl | null {
  const inSeason = useSnowSeason();
  const reducedMotion = usePrefersReducedMotion();
  const chosen = useSyncExternalStore(subscribe, choice);
  const on = chosen === null ? !reducedMotion : chosen === 'on';
  const toggle = useCallback(() => setSnow(!on), [on]);
  return inSeason ? { on, toggle } : null;
}
