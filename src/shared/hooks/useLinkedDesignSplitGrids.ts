/**
 * The saved designs that cut along grid lines, with the facts a layout needs to
 * cut their placed bins where the export does.
 *
 * Same wiring as `useLinkedDesignsKeptWhole`: the bin-designer registry carries
 * the facts (`CustomBinRef.splitGrid`) and the shell registers it here, so shared
 * code reads them without importing the feature. Unregistered, every design
 * cuts equal pieces.
 */

import { useSyncExternalStore } from 'react';
import type { DesignId } from '@/core/types';
import type { LinkedSplitGrid } from '@/shared/utils/splitFootCells';

export interface LinkedSplitGridsSource {
  /** The same map until `subscribe` reports a change. */
  readonly read: () => ReadonlyMap<DesignId, LinkedSplitGrid>;
  readonly subscribe: (onChange: () => void) => () => void;
}

const NONE: ReadonlyMap<DesignId, LinkedSplitGrid> = new Map();
const listeners = new Set<() => void>();
let source: LinkedSplitGridsSource | null = null;
let stopSource: (() => void) | null = null;

function notify(): void {
  for (const listener of listeners) listener();
}

export function registerLinkedSplitGrids(next: LinkedSplitGridsSource | null): void {
  stopSource?.();
  source = next;
  stopSource = next ? next.subscribe(notify) : null;
  notify();
}

function subscribe(onChange: () => void): () => void {
  listeners.add(onChange);
  return () => listeners.delete(onChange);
}

function read(): ReadonlyMap<DesignId, LinkedSplitGrid> {
  return source?.read() ?? NONE;
}

export function useLinkedDesignSplitGrids(): ReadonlyMap<DesignId, LinkedSplitGrid> {
  return useSyncExternalStore(subscribe, read, read);
}
