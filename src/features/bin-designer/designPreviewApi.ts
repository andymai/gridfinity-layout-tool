/**
 * The design preview API for code outside the designer. Each call loads the
 * preview controller (`utils/designPreview.ts`) on first use, so the eager
 * feature barrel does not carry it into the startup bundle.
 */

import type { BinParams } from './types';

const controller = () => import('./utils/designPreview');

/** Show `params` as a proposal over the live design; false for anything but a bin. */
export async function startDesignPreview(params: BinParams): Promise<boolean> {
  return (await controller()).startDesignPreview(params);
}

/** Remove the preview and write nothing. */
export async function clearDesignPreview(): Promise<void> {
  (await controller()).clearDesignPreview();
}

/**
 * Run `mutate` (one transaction) as the Apply of the open preview, which then
 * stays on top until the live canvas has built it. False, with `mutate` not
 * run, when no preview is open.
 */
export async function applyDesignPreview(mutate: () => void): Promise<boolean> {
  return (await controller()).applyDesignPreview(mutate);
}
