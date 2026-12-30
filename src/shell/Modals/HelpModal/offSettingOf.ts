import type { HelpEntry } from '@/shared/help/helpEntry';
import type { OffSetting } from '@/shared/help/shownOffSettings';

/** Why the open page has this entry's setting off, if it does. */
export function offSettingOf(
  entry: HelpEntry,
  read: (id: string) => OffSetting | null
): OffSetting | null {
  if (entry.kind !== 'feature') return null;
  return read(entry.id) ?? read(entry.target.controlId);
}
