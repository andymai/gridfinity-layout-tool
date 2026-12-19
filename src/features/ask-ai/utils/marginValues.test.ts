import { describe, expect, it } from 'vitest';
import en from '@/i18n/locales/en';
import { createTestBin } from '@/test/testUtils';
import { marginChangedValues, marginOpValues } from './marginValues';

const english = (key: string, vars?: Record<string, unknown>): string =>
  (en[key] ?? key).replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name]));

describe('marginOpValues', () => {
  it('names each field of the op in the words of the inspector', () => {
    expect(
      marginOpValues(
        { extendToMargin: false, marginTaper: { profile: 'draft', angleDeg: 3 } },
        english
      )
    ).toEqual(['Extend into drawer margin: Off', 'Profile: Draft', 'Lean: 3°']);
  });
});

describe('marginChangedValues', () => {
  const tapered = createTestBin({
    extendToMargin: true,
    marginTaper: { profile: 'chamfer', bandHeight: 14, enabled: true, flare: 3 },
  });

  it('names the lean of a new draft, and not the band that a draft does not use', () => {
    const draft = createTestBin({
      ...tapered,
      marginTaper: { profile: 'draft', bandHeight: 14, enabled: true, flare: 3, angleDeg: 2.5 },
    });
    expect(marginChangedValues(tapered, draft, english)).toEqual(['Profile: Draft', 'Lean: 2.5°']);
  });

  it('names only the switch when a taper turns off, and nothing when no setting moves', () => {
    const off = createTestBin({
      ...tapered,
      marginTaper: { profile: 'chamfer', bandHeight: 14, enabled: false, flare: 3 },
    });
    expect(marginChangedValues(tapered, off, english)).toEqual(['Taper walls: Off']);
    expect(marginChangedValues(tapered, tapered, english)).toEqual([]);
  });
});
