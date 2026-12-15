import { create } from 'zustand';
import type { BinId, LayoutId } from '@/core/types';
import { binId, layoutId } from '@/core/types';

const STORAGE_KEY = 'gridfinity-design-origin-v1';

export interface DesignOrigin {
  readonly layoutId: LayoutId;
  readonly binId: BinId;
  /** Null while the designer makes a new design for the bin. */
  readonly designId: string | null;
}

interface DesignOriginState {
  readonly origin: DesignOrigin | null;
  /**
   * Set when the designer shows the origin's design. Until then a different
   * design on screen is the one the designer had before it loaded this one.
   */
  readonly opened: boolean;
}

const NONE: DesignOriginState = { origin: null, opened: false };

function readStored(): DesignOriginState {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (raw === null) return NONE;
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null) return NONE;
    const record = value as Record<string, unknown>;
    if (typeof record.layoutId !== 'string' || typeof record.binId !== 'string') return NONE;
    if (typeof record.designId !== 'string' && record.designId !== null) return NONE;
    return {
      origin: {
        layoutId: layoutId(record.layoutId),
        binId: binId(record.binId),
        designId: record.designId,
      },
      opened: record.opened === true,
    };
  } catch {
    return NONE;
  }
}

function store(state: DesignOriginState): void {
  try {
    if (state.origin === null) sessionStorage.removeItem(STORAGE_KEY);
    else
      sessionStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ ...state.origin, opened: state.opened })
      );
  } catch {
    // Without storage the origin lasts until a reload.
  }
}

export const useDesignOriginStore = create<DesignOriginState>()(readStored);

function write(origin: DesignOrigin | null, opened = false): void {
  const next = { origin, opened };
  store(next);
  useDesignOriginStore.setState(next);
}

export function setDesignOrigin(origin: DesignOrigin): void {
  write(origin);
}

export function clearDesignOrigin(): void {
  write(null);
}

/** Gives the origin the id of the design that the designer made for its bin. */
export function claimDesignOrigin(fromBinId: BinId, designId: string): void {
  const { origin } = useDesignOriginStore.getState();
  if (origin === null || origin.binId !== fromBinId || origin.designId !== null) return;
  write({ ...origin, designId });
}

/** Ends the origin when the designer opens a design other than its own. */
export function trackDesignOrigin(currentDesignId: string | null): void {
  const { origin, opened } = useDesignOriginStore.getState();
  // A null is a design that is still loading, as after a reload, or a blank one.
  if (origin === null || currentDesignId === null) return;
  if (currentDesignId === origin.designId) {
    if (!opened) write(origin, true);
  } else if (opened) {
    clearDesignOrigin();
  }
}
