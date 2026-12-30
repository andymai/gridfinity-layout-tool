import type { TFunction } from '@/i18n';
import type { OffSetting } from '@/shared/help/shownOffSettings';
import { connectorLockReason, type ConnectorLock } from '../../utils/connectorLocks';
import { PLATE_CONTROL } from './plateControls';

export interface PlateFacts {
  readonly onePiece: ConnectorLock | undefined;
  readonly stackEnabled: boolean;
  readonly mixedSizes: boolean;
  readonly outlineActive: boolean;
}

const NOT_IN_A_STACK: ReadonlySet<string> = new Set([
  PLATE_CONTROL.magnets,
  PLATE_CONTROL.floor,
  PLATE_CONTROL.screws,
  PLATE_CONTROL.mountMagnets,
]);

/** Tells why a setting of the Base section is off, and the switch that hides it. */
export function offPlateSettings(
  { onePiece, stackEnabled, mixedSizes, outlineActive }: PlateFacts,
  t: TFunction
): (id: string) => OffSetting | null {
  const turnOff = (labelKey: string, at: string): OffSetting => ({
    reason: t('help.off.turnOffFirst', { name: t(labelKey) }),
    at,
  });

  return (id) => {
    if (id === PLATE_CONTROL.connectors) {
      return onePiece ? { reason: connectorLockReason(onePiece, t) } : null;
    }
    const hidden = NOT_IN_A_STACK.has(id) || (id === PLATE_CONTROL.eco && !mixedSizes);
    if (stackEnabled && hidden) {
      return turnOff('baseplate.stackPrint.enable', PLATE_CONTROL.stack);
    }
    if (outlineActive && id === PLATE_CONTROL.cornerRadius) {
      return turnOff('baseplate.syncWithLayout', PLATE_CONTROL.sync);
    }
    return null;
  };
}
