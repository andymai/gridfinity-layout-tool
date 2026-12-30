import type { OffSetting } from '@/features/bin-designer/search/controlAvailability';
import type { HelpEntry } from '@/shared/help/helpEntry';

/** Why the open page has this entry's setting off, if it does. */
export function offSettingOf(
  entry: HelpEntry,
  read: (id: string) => OffSetting | null
): OffSetting | null {
  if (entry.kind !== 'feature' || !entry.routes?.includes('designer')) return null;
  return read(entry.id) ?? read(entry.target.controlId);
}
