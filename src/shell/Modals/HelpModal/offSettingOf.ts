import { PLATE_CONTROL } from '@/features/baseplate/components/BaseplatePanel/plateControls';
import { useBaseplatePageStore } from '@/features/baseplate/store/baseplatePageStore';
import { connectorLockReason, onePieceLock } from '@/features/baseplate/utils/connectorLocks';
import {
  shownOffSettings,
  type OffSetting,
} from '@/features/bin-designer/search/controlAvailability';
import type { TFunction } from '@/i18n';
import type { HelpEntry, HelpRoute } from '@/shared/help/helpEntry';

type ReadOff = (id: string) => OffSetting | null;

/** Which settings the open page has off now. */
export function offSettingsOn(page: HelpRoute, t: TFunction): ReadOff {
  if (page === 'designer') return shownOffSettings();
  const { tiling } = useBaseplatePageStore.getState();
  const lock = page === 'baseplate' && tiling ? onePieceLock(tiling) : undefined;
  return (id) =>
    lock && id === PLATE_CONTROL.connectors ? { reason: connectorLockReason(lock, t) } : null;
}

/** Why the open page has this entry's setting off, if it does. */
export function offSettingOf(entry: HelpEntry, page: HelpRoute, read: ReadOff): OffSetting | null {
  if (entry.kind !== 'feature' || !entry.routes?.includes(page)) return null;
  return read(entry.id) ?? read(entry.target.controlId);
}
