/**
 * A proposed design shown over the live canvas. It lives apart from the
 * designer store, so showing one writes nothing to the design, its history,
 * autosave or the captures. `utils/designPreview.ts` drives it.
 */

import { create } from 'zustand';
import { getStaticTranslation } from '@/i18n';
import { useToastStore } from '@/core/store/toast';
import type { BinParams } from '../types';
import type { DisplayedOverride } from './displayedDesign';

/**
 * - `open`: shown for review; it builds until its mesh lands.
 * - `applied`: the design now holds the proposal, and the preview stays on
 *   top until the live canvas has built it.
 * - `leaving`: fading out over the live canvas, which now matches it.
 */
export type DesignPreviewPhase = 'open' | 'applied' | 'leaving';

export interface DesignPreviewSession extends DisplayedOverride {
  readonly id: number;
  readonly phase: DesignPreviewPhase;
  /**
   * The design asked for. `params` is the design the shown mesh belongs to: a
   * revision keeps the last proposal's params and mesh together until its own
   * mesh lands.
   */
  readonly proposal: BinParams;
  /** Why the build failed, when `generation.status` is `error`. */
  readonly error: string | null;
}

interface DesignPreviewState {
  readonly session: DesignPreviewSession | null;
}

export const useDesignPreviewStore = create<DesignPreviewState>()(() => ({ session: null }));

export function isDesignPreviewActive(): boolean {
  return useDesignPreviewStore.getState().session !== null;
}

/**
 * True, after a toast that says why, while a preview shows. For an action that
 * captures the live scene or replaces the design, checked when it runs.
 */
export function blockedByDesignPreview(): boolean {
  if (!isDesignPreviewActive()) return false;
  useToastStore
    .getState()
    .addToast(getStaticTranslation('binDesigner.preview.applyOrDiscardFirst'), 'info');
  return true;
}

/** True while a preview shows or builds; the actions that capture the scene wait for it to go. */
export function useDesignPreviewActive(): boolean {
  return useDesignPreviewStore((s) => s.session !== null);
}

export function useDesignPreview<T>(selector: (session: DesignPreviewSession | null) => T): T {
  return useDesignPreviewStore((s) => selector(s.session));
}

/** True while an open preview is building, so background renders wait for it. */
export function previewBuilding(): boolean {
  const session = useDesignPreviewStore.getState().session;
  return session?.phase === 'open' && session.generation.status === 'generating';
}
