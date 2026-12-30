import { describe, expect, it } from 'vitest';
import type { MobilePanel } from '@/core/store';
import type { TFunction, Translations } from '@/i18n';
import de from '@/i18n/locales/de.json';
import { testT } from '@/test/i18nTestUtils';
import { getPanelTitle } from '@/shell/Mobile/panelUtils';

const ENGLISH_TITLES: Record<NonNullable<MobilePanel>, string> = {
  layers: 'Layers & bins',
  inspector: 'Bin properties',
  categories: 'Categories',
  print: 'Bin list',
  settings: 'Settings',
  layouts: 'My Layouts',
  participants: 'Collaborators',
};

const german: Translations = de;
const germanT: TFunction = (key) => german[key] ?? key;

describe('getPanelTitle', () => {
  it.each(Object.entries(ENGLISH_TITLES) as [NonNullable<MobilePanel>, string][])(
    'gives the English title of the %s panel',
    (panel, title) => {
      expect(getPanelTitle(panel, testT)).toBe(title);
    }
  );

  it('gives the German title of the bin list', () => {
    expect(getPanelTitle('print', germanT)).toBe('Bin-Liste');
  });

  it('gives the German title of a panel with its own key', () => {
    expect(getPanelTitle('layers', germanT)).toBe('Ebenen & Bins');
  });
});
