import { create } from 'zustand';
import type { AskAiMode } from '@/features/ask-ai/utils/askAiMode';

export const DOCK_WIDTH = { min: 360, max: 560, fallback: 392 } as const;

const WIDTH_KEY = 'gridfinity-ask-ai-dock-width';
// A collapsed panel's rail, and the strip that the layout editor's inspector leaves beside the dock.
const RAIL = 48;
const LEFT_PANEL_DEFAULT_WIDTH: Record<AskAiMode, number> = {
  layout: 288,
  designer: 320,
  baseplate: 288,
};
const GRID_MIN_WIDTH = 480;
const VIEW_3D_MIN_WIDTH = 400;
const MIN_WORK_WIDTH: Record<AskAiMode, number> = {
  layout: GRID_MIN_WIDTH,
  designer: VIEW_3D_MIN_WIDTH,
  baseplate: VIEW_3D_MIN_WIDTH,
};

const clamp = (width: number): number =>
  Math.round(Math.max(DOCK_WIDTH.min, Math.min(DOCK_WIDTH.max, width)));

function readWidth(): number {
  try {
    const stored = Number.parseFloat(globalThis.localStorage.getItem(WIDTH_KEY) ?? '');
    return Number.isFinite(stored) ? clamp(stored) : DOCK_WIDTH.fallback;
  } catch {
    return DOCK_WIDTH.fallback;
  }
}

function writeWidth(width: number | null): void {
  try {
    if (width === null) globalThis.localStorage.removeItem(WIDTH_KEY);
    else globalThis.localStorage.setItem(WIDTH_KEY, String(width));
  } catch {
    // A blocked store keeps the width for this page only.
  }
}

interface DockWidthState {
  /** The width that the reader chose, which a narrow window can cut. */
  readonly width: number;
  readonly setWidth: (width: number) => void;
  readonly reset: () => void;
}

export const useDockWidth = create<DockWidthState>()((set) => ({
  width: readWidth(),
  setWidth: (width) => {
    const next = clamp(width);
    writeWidth(next);
    set({ width: next });
  },
  reset: () => {
    writeWidth(null);
    set({ width: DOCK_WIDTH.fallback });
  },
}));

export interface DockLayout {
  /** The dock's width on screen. */
  readonly width: number;
  /** The widest that a drag can make the dock in this window. */
  readonly maxWidth: number;
  /** The width that is left for the tool's left panel once the work area has its least width. */
  readonly leftRoom: number;
  /** The left panel's default width does not fit that room, so the panel gives way. */
  readonly yieldLeft: boolean;
}

/**
 * The dock beside a tool's work area, from the window's width alone: a rule
 * that read the work area's own width would change that width and run again.
 */
export function dockLayout(viewportWidth: number, preferred: number, mode: AskAiMode): DockLayout {
  const rightRail = mode === 'layout' ? RAIL : 0;
  const maxWidth = clamp(viewportWidth - RAIL - rightRail - MIN_WORK_WIDTH[mode]);
  const width = Math.min(clamp(preferred), maxWidth);
  const leftRoom = viewportWidth - rightRail - width - MIN_WORK_WIDTH[mode];
  return { width, maxWidth, leftRoom, yieldLeft: leftRoom < LEFT_PANEL_DEFAULT_WIDTH[mode] };
}
