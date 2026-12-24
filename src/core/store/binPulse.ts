import { create } from 'zustand';
import type { BinId } from '@/core/types';

/** The length of `animate-bin-pulse` in index.css. */
export const BIN_PULSE_MS = 1200;

interface BinPulseState {
  readonly pulsing: ReadonlySet<BinId>;
}

const NONE: ReadonlySet<BinId> = new Set();

export const useBinPulseStore = create<BinPulseState>()(() => ({ pulsing: NONE }));

let timer: ReturnType<typeof setTimeout> | undefined;

/**
 * Pulses the bins once. A bin that already pulses keeps its animation, so two
 * calls close together do not restart it.
 */
export function pulseBins(ids: readonly BinId[]): void {
  if (ids.length === 0) return;
  const { pulsing } = useBinPulseStore.getState();
  useBinPulseStore.setState({ pulsing: new Set([...pulsing, ...ids]) });
  clearTimeout(timer);
  timer = setTimeout(() => useBinPulseStore.setState({ pulsing: NONE }), BIN_PULSE_MS);
}

export function useBinPulsing(id: BinId): boolean {
  return useBinPulseStore((s) => s.pulsing.has(id));
}
