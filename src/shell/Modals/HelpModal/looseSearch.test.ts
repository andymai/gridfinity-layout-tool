import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Locale } from '@/i18n';
import type { TFunction } from '@/i18n/context';
import type { HelpEntry, HelpRoute } from '@/shared/help/helpEntry';
import { searchHelpEntries } from './helpSearch';
import { findHelpEntries, MAX_LOOSE_ROWS } from './looseSearch';
import { settingEntries } from './settingEntries';

const texts = import.meta.glob<Record<string, string>>('/src/i18n/locales/*.json', {
  eager: true,
  import: 'default',
});
const translate =
  (locale: Locale): TFunction =>
  (key) =>
    texts[`/src/i18n/locales/${locale}.json`]?.[key] ?? key;
const entriesOf = (page: HelpRoute, locale: Locale): HelpEntry[] =>
  settingEntries({
    page,
    locale,
    askAi: true,
    askAiSetting: true,
    slideTray: true,
    desktop: true,
  });

const rows = (query: string, page: HelpRoute = 'layout', locale: Locale = 'en'): string[] => {
  const t = translate(locale);
  return findHelpEntries(entriesOf(page, locale), query, t, page, locale).map(({ entry }) =>
    t(entry.titleKey)
  );
};
const strictRows = (query: string, page: HelpRoute = 'layout'): string[] => {
  const t = translate('en');
  return searchHelpEntries(entriesOf(page, 'en'), query, t, page).map(({ entry }) =>
    t(entry.titleKey)
  );
};

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-30T12:00:00Z'), toFake: ['Date'] });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('a phrase', () => {
  it.each([
    ['my bed is 220', 'layout', 'Print bed size'],
    ['my bed is 220', 'baseplate', 'Print bed size (baseplate)'],
    ['center it', 'designer', 'Center in bin'],
    ['center it', 'layout', 'Center in bin'],
    ["magnets don't fit", 'designer', 'Magnet holes'],
    ['magnets don’t fit', 'layout', 'Magnet holes'],
    ['lid falls off', 'layout', 'Lid'],
    ['add magnets', 'designer', 'Magnet holes'],
    ['add magnets', 'layout', 'Magnet holes'],
    ['add text', 'designer', 'Wall text'],
    ['change color', 'layout', 'Categories'],
    ['change color', 'designer', 'Multi-color zones'],
    ['make bin bigger', 'layout', 'Bin dimensions'],
    ['make it bigger', 'designer', 'Bin dimensions'],
    ['thicker walls', 'layout', 'Wall thickness'],
    ['size of my drawer', 'layout', 'Drawer size'],
    ['my drawer is 400 mm', 'layout', 'Drawer size'],
    ['I want inches', 'layout', 'Measure in'],
    ['change to inches', 'designer', 'Measure in'],
    ['switch language', 'baseplate', 'Language'],
    ['print time', 'layout', 'Print estimates'],
    ['doesn’t fit', 'layout', 'Split to fit the print bed'],
    ['wont fit', 'designer', 'Split to fit the print bed'],
    ['import', 'layout', 'Import'],
  ] as const)('"%s" on %s finds %s first', (query, page, title) => {
    expect(rows(query, page)[0]).toBe(title);
  });

  it.each(['too tight', 'too loose', 'loose', 'tight fit', 'rattle'])(
    'finds, for "%s", the parts whose fit can be set',
    (query) => {
      const found = rows(query, 'designer');
      expect(found).toEqual(
        expect.arrayContaining(['Magnet holes', 'Attachment', 'Removable dividers'])
      );
      expect(found).toEqual(expect.arrayContaining(['Custom cutouts', 'Connectors']));
    }
  );

  it.each([
    ['de', 'mein Druckbett ist 220', 'opt-print-bed'],
    ['de', 'Magnete passen nicht', 'opt-magnets'],
    ['de', 'zu eng', 'opt-magnets'],
    ['de', 'Farbe ändern', 'feature/bin-designer/colors'],
    ['fr', 'changer la couleur', 'feature/bin-designer/colors'],
    ['es', 'cambiar el color', 'feature/bin-designer/colors'],
    ['pt-BR', 'mudar a cor', 'feature/bin-designer/colors'],
    ['it', 'cambiare il colore', 'feature/bin-designer/colors'],
    ['nl', 'kleur veranderen', 'feature/bin-designer/colors'],
    ['sv', 'ändra färg', 'feature/bin-designer/colors'],
    ['nb', 'endre farge', 'feature/bin-designer/colors'],
    ['pl', 'zmienić kolor', 'feature/bin-designer/colors'],
    ['cs', 'změnit barvu', 'feature/bin-designer/colors'],
    ['uk', 'змінити колір', 'feature/bin-designer/colors'],
    ['ka', 'ფერის შეცვლა', 'feature/bin-designer/colors'],
    ['ko', '자석이 안 맞아요', 'opt-magnets'],
    ['ja', '磁石が入らない', 'opt-magnets'],
    ['ja', '色を変えたい', 'feature/bin-designer/colors'],
    ['zh-CN', '我的磁铁太松了', 'opt-magnets'],
  ] as const)('finds, in %s, "%s"', (locale, query, id) => {
    const t = translate(locale);
    const found = findHelpEntries(entriesOf('designer', locale), query, t, 'designer', locale);
    expect(found.slice(0, 3).map(({ entry }) => entry.id)).toContain(id);
  });
});

describe('a word with a typing error', () => {
  it.each([
    ['magnts', 'magnet'],
    ['magnits', 'magnet'],
    ['lable', 'label'],
    ['colr', 'color'],
    ['heigth', 'height'],
    ['devider', 'divider'],
    ['dividr', 'divider'],
    ['languge', 'language'],
    ['lanuage', 'language'],
    ['conector', 'connectors'],
    ['inchs', 'inches'],
    ['scrwe', 'screw'],
    ['wdith', 'width'],
    ['drawr', 'drawer'],
  ])('"%s" finds first what "my %s" finds first', (typo, word) => {
    for (const page of ['layout', 'designer', 'baseplate'] as const) {
      const [first] = rows(typo, page);
      expect(first, page).toBe(rows(`my ${word}`, page)[0]);
      expect(strictRows(word, page), page).toContain(first);
    }
  });

  it.each([
    ['magnts', 'Magnet holes'],
    ['colr', 'Categories'],
    ['heigth', 'Height unit (mm)'],
    ['devider', 'Interior dividers'],
    ['languge', 'Language'],
    ['conector', 'Connectors'],
    ['inchs', 'Measure in'],
    ['scrwe', 'Screw holes'],
    ['drawr', 'Drawer size'],
  ])('on the layout page, "%s" finds %s first', (typo, title) => {
    expect(rows(typo)[0]).toBe(title);
  });

  it('ranks below a word that is right', () => {
    const found = rows('heigth and lid');
    expect(found.indexOf('Lid')).toBeGreaterThanOrEqual(0);
    expect(found.indexOf('Lid')).toBeLessThan(found.indexOf('Height unit (mm)'));
  });

  it('may have two errors from 8 letters on, and one from 4', () => {
    expect(rows('conectros')).toContain('Connectors');
    expect(rows('hiegth')).toEqual([]);
    expect(rows('ldi')).toEqual([]);
  });

  it.each(['latch', 'lost', 'ender'])('gets no guess with another first letter: "%s"', (query) => {
    for (const page of ['layout', 'designer', 'baseplate'] as const) {
      expect(rows(query, page), page).toEqual([]);
    }
  });

  it('gets no guess where the app has the word', () => {
    expect(rows('my walls')).not.toContain('Collar');
    expect(rows('my walls')[0]).toBe('Walls');
  });
});

describe('a word inside a compound of the title', () => {
  it.each([
    ['de', 'löcher'],
    ['nl', 'gaten'],
    ['sv', 'hål'],
    ['nb', 'hull'],
  ] as const)('is in the words of the setting in %s: "%s"', (locale, query) => {
    const found = findHelpEntries(
      entriesOf('designer', locale),
      query,
      translate(locale),
      'designer',
      locale
    ).map(({ entry }) => entry.id);
    expect(found).toEqual(expect.arrayContaining(['opt-magnets', 'opt-screws']));
  });
});

describe('the second search', () => {
  it('runs only when the first finds nothing', () => {
    for (const query of ['magnet', 'print bed', 'lid', 'open side']) {
      expect(rows(query)).toEqual(strictRows(query));
      expect(rows(query).length).toBeGreaterThan(0);
    }
  });

  it.each(['220', 'xyzzy', 'is it my', 'how do I', 'e', '6x2'])(
    'finds nothing for "%s"',
    (query) => {
      expect(rows(query)).toEqual([]);
    }
  );

  it.each(['my bed is 220', 'make bin bigger', 'lid falls off'])(
    `lists at most ${MAX_LOOSE_ROWS} rows for "%s"`,
    (query) => {
      expect(rows(query).length).toBeLessThanOrEqual(MAX_LOOSE_ROWS);
    }
  );
});
