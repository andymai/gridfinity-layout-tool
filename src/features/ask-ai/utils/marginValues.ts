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
  // The export reads a taper only through the margin flag, so a saved taper can start to print
  // with the flag or with its own switch: then each of its values is new on the print.
  const printed = before.extendToMargin === true && before.marginTaper?.enabled === true;
  const prints = extend && after.marginTaper?.enabled === true;
  const was = prints && !printed ? undefined : before.marginTaper;
  const now = after.marginTaper;
  const fields: (keyof MarginTaper)[] =
    now?.profile === 'draft' ? ['profile', 'angleDeg'] : ['profile', 'bandHeight', 'flare'];
  const taper: Record<string, unknown> = {};
  const on = now?.enabled === true;
  if (on !== (was?.enabled === true)) taper.enabled = on;
  // A taper that is off keeps its saved fields, and Apply writes them too.
  for (const key of fields) {
    const value = now?.[key];
    if (value !== undefined && value !== was?.[key]) taper[key] = value;
  }
  return named(t, extend === (before.extendToMargin === true) ? undefined : extend, taper);
}
