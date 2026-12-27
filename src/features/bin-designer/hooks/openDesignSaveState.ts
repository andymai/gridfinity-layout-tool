import { useSyncExternalStore } from 'react';

let isStored: (() => boolean) | null = null;
let unsaved = false;
const listeners = new Set<() => void>();

function publish(next: boolean): void {
  if (next === unsaved) return;
  unsaved = next;
  for (const listener of listeners) listener();
}

export function registerOpenDesignStoredCheck(check: () => boolean): () => void {
  isStored = check;
  publish(!check());
  return () => {
    if (isStored !== check) return;
    isStored = null;
    publish(false);
  };
}

export function refreshOpenDesignSaveState(): void {
  publish(isStored !== null && !isStored());
}

export function isOpenDesignStored(): boolean {
  return isStored?.() ?? true;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const getUnsaved = (): boolean => unsaved;

export function useOpenDesignUnsaved(): boolean {
  return useSyncExternalStore(subscribe, getUnsaved, getUnsaved);
}
