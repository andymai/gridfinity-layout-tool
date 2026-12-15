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

function readStored(): DesignOrigin | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (raw === null) return null;
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null) return null;
    const record = value as Record<string, unknown>;
    if (typeof record.layoutId !== 'string' || typeof record.binId !== 'string') return null;
    if (typeof record.designId !== 'string' && record.designId !== null) return null;
    return {
      layoutId: layoutId(record.layoutId),
      binId: binId(record.binId),
      designId: record.designId,
    };
  } catch {
    return null;
  }
}

function store(origin: DesignOrigin | null): void {
  try {
    if (origin === null) sessionStorage.removeItem(STORAGE_KEY);
    else sessionStorage.setItem(STORAGE_KEY, JSON.stringify(origin));
  } catch {
    // Without storage the origin lasts until a reload.
  }
}

export const useDesignOriginStore = create<DesignOriginState>()(() => ({
  origin: readStored(),
  opened: false,
}));

function write(origin: DesignOrigin | null): void {
  store(origin);
  useDesignOriginStore.setState({ origin, opened: false });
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
  if (origin === null || origin.designId === null) return;
  if (currentDesignId === origin.designId) {
    if (!opened) useDesignOriginStore.setState({ opened: true });
  } else if (opened) {
    clearDesignOrigin();
  }
}
