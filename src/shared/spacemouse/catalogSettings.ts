import { err, ok, storageQuotaExceeded } from '@/core/result';
import type { Result, StorageError } from '@/core/result';
import type { SpaceMouseCatalogValues } from '@/shared/schema/settingsCatalog';
import { useSpaceMouseStore } from './settingsStore';
import type { SpaceMouseSettings } from './types';

interface SpaceMouseDurable {
  readonly enabled: boolean;
  readonly settings: SpaceMouseSettings;
}

export function spaceMouseCatalogValues({
  enabled,
  settings,
}: SpaceMouseDurable): SpaceMouseCatalogValues {
  return {
    'spaceMouse.enabled': enabled,
    'spaceMouse.sensitivity': settings.sensitivity,
    'spaceMouse.translateSpeed': settings.translateSpeed,
    'spaceMouse.rotateSpeed': settings.rotateSpeed,
    'spaceMouse.invert.panX': settings.invert.panX,
    'spaceMouse.invert.panY': settings.invert.panY,
    'spaceMouse.invert.zoom': settings.invert.zoom,
    'spaceMouse.invert.orbitH': settings.invert.orbitH,
    'spaceMouse.invert.orbitV': settings.invert.orbitV,
  };
}

export const readSpaceMouseCatalog = (): SpaceMouseCatalogValues =>
  spaceMouseCatalogValues(useSpaceMouseStore.getState());

/** The store takes the values even when the browser refuses to save them, as `persist` throws after `set`. */
export function writeSpaceMouseCatalog(
  values: Partial<SpaceMouseCatalogValues>
): Result<void, StorageError> {
  try {
    setSpaceMouseCatalog(values);
    return ok(undefined);
  } catch (cause) {
    return err(storageQuotaExceeded(undefined, undefined, cause));
  }
}

function setSpaceMouseCatalog(values: Partial<SpaceMouseCatalogValues>): void {
  useSpaceMouseStore.setState(({ enabled, settings }) => ({
    enabled: values['spaceMouse.enabled'] ?? enabled,
    settings: {
      sensitivity: values['spaceMouse.sensitivity'] ?? settings.sensitivity,
      translateSpeed: values['spaceMouse.translateSpeed'] ?? settings.translateSpeed,
      rotateSpeed: values['spaceMouse.rotateSpeed'] ?? settings.rotateSpeed,
      invert: {
        panX: values['spaceMouse.invert.panX'] ?? settings.invert.panX,
        panY: values['spaceMouse.invert.panY'] ?? settings.invert.panY,
        zoom: values['spaceMouse.invert.zoom'] ?? settings.invert.zoom,
        orbitH: values['spaceMouse.invert.orbitH'] ?? settings.invert.orbitH,
        orbitV: values['spaceMouse.invert.orbitV'] ?? settings.invert.orbitV,
      },
    },
  }));
}
