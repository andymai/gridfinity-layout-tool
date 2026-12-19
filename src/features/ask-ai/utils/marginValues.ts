import type { Bin } from '@/core/types';
import type { TFunction } from '@/i18n';
import type { MarginEdit, MarginTaper } from '@/shared/utils/marginEdit';

type Taper = NonNullable<MarginEdit['taper']>;

const PROFILE_KEYS: Record<MarginTaper['profile'], string> = {
  chamfer: 'inspector.taper.chamfer',
  fillet: 'inspector.taper.fillet',
  draft: 'inspector.taper.draft',
};

function named(t: TFunction, extend: boolean | undefined, taper: Taper | undefined): string[] {
  const onOff = (on: boolean): string => t(on ? 'askAi.setting.on' : 'askAi.setting.off');
  const values: string[] = [];
  if (extend !== undefined) {
    values.push(
      t('askAi.change.setting', { setting: t('inspector.extendToMargin'), value: onOff(extend) })
    );
  }
  if (taper === undefined) return values;
  if (taper.enabled !== undefined) {
    values.push(
      t('askAi.change.setting', { setting: t('inspector.taper'), value: onOff(taper.enabled) })
    );
  }
  if (taper.profile !== undefined) {
    values.push(
      t('askAi.change.setting', {
        setting: t('inspector.taper.profile'),
        value: t(PROFILE_KEYS[taper.profile]),
      })
    );
  }
  if (taper.bandHeight !== undefined) {
    values.push(
      t('askAi.change.settingMm', {
        setting: t('inspector.taper.height'),
        value: String(taper.bandHeight),
      })
    );
  }
  if (taper.flare !== undefined) {
    values.push(
      t('askAi.change.settingMm', {
        setting: t('inspector.taper.flare'),
        value: String(taper.flare),
      })
    );
  }
  if (taper.angleDeg !== undefined) {
    values.push(
      t('askAi.change.settingDegrees', {
        setting: t('inspector.taper.lean'),
        value: String(taper.angleDeg),
      })
    );
  }
  return values;
}

/** The margin fields that an update names, in the inspector's words. */
export function marginOpValues(
  set: { readonly extendToMargin?: boolean; readonly marginTaper?: Taper },
  t: TFunction
): string[] {
  return named(t, set.extendToMargin, set.marginTaper);
}

/**
 * Each margin setting that differs between the bin before and after the set,
 * so the card names the defaults that a taper fills in and the margin that it
 * turns on.
 */
export function marginChangedValues(before: Bin, after: Bin, t: TFunction): string[] {
  const extend = after.extendToMargin === true;
  const was = before.marginTaper;
  const now = after.marginTaper?.enabled === true ? after.marginTaper : undefined;
  const fields: (keyof MarginTaper)[] =
    now?.profile === 'draft' ? ['profile', 'angleDeg'] : ['profile', 'bandHeight', 'flare'];
  const taper: Record<string, unknown> = {};
  if ((now !== undefined) !== (was?.enabled === true)) taper.enabled = now !== undefined;
  for (const key of now === undefined ? [] : fields) {
    if (now?.[key] !== undefined && now[key] !== was?.[key]) taper[key] = now[key];
  }
  return named(t, extend === (before.extendToMargin === true) ? undefined : extend, taper);
}
