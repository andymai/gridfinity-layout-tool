import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SUPPORTED_LOCALES, type Locale } from '@/i18n/types';
import type { TFunction } from '@/i18n/context';
import type { HelpEntry, HelpRoute } from '@/shared/help/helpEntry';
import { searchHelpEntries } from './helpSearch';
import searchWords from './searchWords.json';
import { settingEntries, type SettingEntryFacts } from './settingEntries';

const texts = import.meta.glob<Record<string, string>>('/src/i18n/locales/*.json', {
  eager: true,
  import: 'default',
});
const translate =
  (locale: Locale): TFunction =>
  (key) =>
    texts[`/src/i18n/locales/${locale}.json`]?.[key] ?? key;

const entriesOf = (page: HelpRoute, facts: Partial<SettingEntryFacts> = {}): HelpEntry[] =>
  settingEntries({
    page,
    locale: 'en',
    askAi: true,
    askAiSetting: true,
    slideTray: true,
    desktop: true,
    ...facts,
  });
const find = (query: string, page: HelpRoute = 'layout', locale: Locale = 'en'): string[] => {
  const t = translate(locale);
  const ranked = searchHelpEntries(entriesOf(page, { locale }), query, t, page);
  return ranked.map(({ entry }) => t(entry.titleKey));
};

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-30T12:00:00Z'), toFake: ['Date'] });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('the Help search', () => {
  it.each([
    ['inches', 'Measure in'],
    ['bed', 'Print bed size'],
    ['center', 'Center in bin'],
    ['centre', 'Center in bin'],
    ['round corners', 'Corner radius'],
    ['rename', 'Rename'],
    ['properties', 'Properties'],
    ['delete design', 'Saved designs'],
    ['divider', 'Grid dividers'],
    ['wall', 'Walls'],
    ['remove wall', 'Open side'],
    ['lid', 'Lid'],
    ['hinge', 'Attachment'],
    ['label', 'Label tabs'],
    ['magnet size', 'Magnet holes'],
    ['clip', 'Connectors'],
    ['margin', 'Padding'],
    ['half size', 'Half-grid mode'],
    ['inside dimensions', 'Compartment sizes'],
    ['dark mode', 'Theme'],
    ['language', 'Language'],
    ['snow', 'Snow'],
  ])('finds "%s" on every page', (query, title) => {
    expect(find(query, 'layout')).toContain(title);
    expect(find(query, 'designer').join()).toContain(title);
    expect(find(query, 'baseplate').join()).toContain(title);
  });

  it.each([
    ['de', 'Zoll', 'settings/measure-unit'],
    ['de', 'Wand', 'feature/bin-designer/walls'],
    ['uk', 'стінка', 'feature/bin-designer/walls'],
    ['uk', 'прибрати стінку', 'opt-open-side'],
    ['ja', '磁石', 'opt-magnets'],
    ['ja', 'ふた', 'feature/bin-designer/lid'],
    ['zh-CN', '圆角', 'bp-corner-radius'],
    ['fr', 'proprietes', 'place/bin-properties'],
    ['de', 'dark mode', 'settings/theme'],
  ] as const)('finds, in %s, "%s"', (locale, query, id) => {
    const found = searchHelpEntries(
      entriesOf('designer', { locale }),
      query,
      translate(locale),
      'designer'
    );
    expect(found.map(({ entry }) => entry.id)).toContain(id);
  });

  it('puts the settings of the open page first', () => {
    expect(find('magnet', 'designer')[0]).toBe('Magnet holes');
    const first = searchHelpEntries(entriesOf('baseplate'), 'magnet', translate('en'), 'baseplate');
    expect(first[0]?.entry.id).toBe('bp-magnet-holes');
  });

  it('lists a setting that several pages share once, as the open page has it', () => {
    const beds = (page: HelpRoute): string[] =>
      searchHelpEntries(entriesOf(page), 'print bed size', translate('en'), page)
        .map(({ entry }) => entry.id)
        .filter((id) => id.includes('bed'));
    expect(beds('layout')).toEqual(['feature/grid-editor/print-bed-size']);
    expect(beds('baseplate')).toEqual(['feature/baseplate/print-bed-size']);
  });

  it.each(SUPPORTED_LOCALES.map(({ code }) => code))('shows no row twice in %s', (locale) => {
    const t = translate(locale);
    for (const key of [
      'binDesigner.lid.enable',
      'binDesigner.lid.section.grip',
      'baseplate.magnetHoles',
    ]) {
      const found = searchHelpEntries(entriesOf('designer', { locale }), t(key), t, 'designer');
      const rows = found
        .filter(({ entry }) => entry.kind !== 'shortcut')
        .map(({ entry }) =>
          [entry.titleKey, ...(entry.place ?? [])].map((text) => t(text)).join(' › ')
        );
      expect(rows.length).toBeGreaterThan(0);
      expect(rows).toEqual([...new Set(rows)]);
    }
  });
});

describe('settingEntries', () => {
  it('gives each entry its own id and the way to it', () => {
    const entries = entriesOf('designer');
    const ids = entries.map(({ id }) => id);
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
    expect(entries.find(({ id }) => id === 'opt-magnets')?.place).toEqual([
      'toolSwitcher.binDesigner',
      'binDesigner.group.base',
    ]);
  });

  it('offers a way to the cutout settings and to the corners of the plate', () => {
    const target = (id: string): string | undefined => {
      const entry = entriesOf('layout').find((it) => it.id === id);
      return entry?.kind === 'feature' ? entry.target.controlId : undefined;
    };
    expect(target('place/center-in-bin')).toBe('bd-interior');
    expect(target('place/cut-depth')).toBe('bd-interior');
    expect(target('bp-corner-radius')).toBe('bp-corner-radius');
  });

  it('gives only the path of a setting that needs the cut editor of a desktop', () => {
    const center = entriesOf('layout', { desktop: false }).find(
      ({ id }) => id === 'place/center-in-bin'
    );
    expect(center?.kind).toBe('tip');
    expect(center?.place).toEqual([
      'toolSwitcher.binDesigner',
      'binDesigner.interior.solid.title',
      'binDesigner.cutoutEditor.inspectorTitle',
    ]);
  });

  it('knows both Import buttons', () => {
    const t = translate('en');
    const found = searchHelpEntries(entriesOf('layout'), 'import', t, 'layout');
    const ways = found
      .filter(({ entry }) => t(entry.titleKey) === 'Import')
      .map(({ entry }) => (entry.place ?? []).map((key) => t(key)).join(' › '));
    expect(ways).toEqual(['Layout › Layouts', 'Bins › Saved designs']);
  });

  it('names only texts that exist', () => {
    const en = translate('en');
    const keys = (['layout', 'designer', 'baseplate'] as const)
      .flatMap((page) => entriesOf(page))
      .flatMap(({ titleKey, descriptionKey, keywordsKey, place }) => [
        titleKey,
        descriptionKey,
        ...(keywordsKey ? [keywordsKey] : []),
        ...(place ?? []),
      ]);
    expect([...new Set(keys)].filter((key) => en(key) === key)).toEqual([]);
  });

  it('leaves out what this reader does not have', () => {
    const ids = (facts: Partial<SettingEntryFacts>): string[] =>
      entriesOf('designer', facts).map(({ id }) => id);
    expect(ids({})).toContain('bd-slide-tray');
    expect(ids({ slideTray: false })).not.toContain('bd-slide-tray');
    expect(ids({})).toContain('opt-tool-set');
    expect(ids({ desktop: false })).not.toContain('opt-tool-set');
    expect(ids({}).length).toBeGreaterThan(ids({ askAiSetting: false }).length);
  });

  it('names the snow only in its season', () => {
    expect(find('snow')).toEqual(['Snow']);
    vi.setSystemTime(new Date('2026-07-01T12:00:00Z'));
    expect(find('snow')).toEqual([]);
  });
});

describe('searchWords.json', () => {
  it('has words in every language for each entry, and only for entries that exist', () => {
    const ids = new Set(
      (['layout', 'designer', 'baseplate'] as const).flatMap((page) =>
        entriesOf(page).map(({ id }) => id)
      )
    );
    for (const [id, words] of Object.entries(searchWords)) {
      expect(ids, id).toContain(id);
      expect(Object.keys(words).sort(), id).toEqual(
        SUPPORTED_LOCALES.map(({ code }) => code).sort()
      );
      for (const [locale, list] of Object.entries(words)) {
        const parts = list.split('|');
        expect(parts, `${id} ${locale}`).toEqual([...new Set(parts.map((word) => word.trim()))]);
        expect(parts, `${id} ${locale}`).not.toContain('');
      }
    }
  });
});
