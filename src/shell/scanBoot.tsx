/**
 * Isolated boot for the `/scan/:token` capture page.
 *
 * Dynamically imported from `main.tsx` so the mobile capture route never pulls
 * the editor, the 3D/generation bundle, or the layout/library store hydration.
 * Mounts only the providers the page needs.
 */

import { getScanToken, isAssistantScanLink } from '@/features/scan-capture';
// ScanPage is imported from its module (not the feature barrel) so the tracer
// it pulls stays in this lazy chunk and never leaks into the eager main bundle.
import { ScanPage } from '@/features/scan-capture/components/ScanPage';
import { lightRoot } from '@/shell/lightRoot';

export function runScanBoot(): void {
  const token = getScanToken();
  if (!token) {
    // No valid token — this route only makes sense with one. Send them home
    // rather than mounting a capture page that would POST to a tokenless URL.
    window.location.replace('/');
    return;
  }

  // Everything that can throw runs before the wait, where bootScanPage catches it.
  const show = lightRoot();
  void show(<ScanPage token={token} forAssistant={isAssistantScanLink()} />);
}
