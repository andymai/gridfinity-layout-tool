import { trackEvent } from './trackEvent';

interface CopySettingsOpened {
  readonly way: string;
  readonly direction: 'to' | 'from';
}

export function trackCopySettingsOpened(opened: CopySettingsOpened | null): void {
  if (opened === null) return;
  trackEvent('copy_settings_opened', { way: opened.way, direction: opened.direction });
}

export function trackCopySettingsCompleted(
  opened: CopySettingsOpened | null,
  designs: number,
  settings: number
): void {
  if (opened === null || designs === 0) return;
  trackEvent('copy_settings_completed', {
    way: opened.way,
    direction: opened.direction,
    designs,
    settings,
  });
}
