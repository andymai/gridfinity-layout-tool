import type { TFunction } from '@/i18n';
import {
  BODY_TYPE_TITLE_KEY,
  deriveBodyType,
} from '@/features/bin-designer/components/panel/BaseSection/bodyType';
import type { BinParams, BinStyle } from '@/features/bin-designer/types';
import type { SyncSetting } from '@/features/bin-designer/utils/settingsSync';
import { getCompartmentCount } from '@/shared/utils/compartmentGrid';

const INTERIOR_TITLE_KEY: Readonly<Record<BinStyle, string>> = {
  standard: 'binDesigner.interior.standard.title',
  slotted: 'binDesigner.interior.slotted.title',
  solid: 'binDesigner.interior.solid.title',
};

/** What the source bin holds for a setting, short enough for the end of its row. */
export function settingValue(
  setting: SyncSetting,
  params: BinParams,
  t: TFunction
): string | undefined {
  switch (setting.id) {
    case 'footprint':
      return `${params.width} × ${params.depth}`;
    case 'height':
      return `${params.height}u`;
    case 'wallThickness':
      return `${params.wallThickness} mm`;
    case 'extraWallHeight':
      return `${params.extraWallHeightMm ?? 0} mm`;
    case 'interiorStyle':
      return t(INTERIOR_TITLE_KEY[params.style]);
    case 'bodyType':
      return t(BODY_TYPE_TITLE_KEY[deriveBodyType(params.base)]);
    case 'compartments':
      return String(getCompartmentCount(params.compartments));
    case 'cutouts':
      return String(params.cutouts.length);
    case 'cornerHoles':
      return t(params.base.cornerHolesOnly ? 'askAi.setting.on' : 'askAi.setting.off');
    default:
      if (setting.on === undefined) return undefined;
      return t(setting.on(params) ? 'askAi.setting.on' : 'askAi.setting.off');
  }
}
