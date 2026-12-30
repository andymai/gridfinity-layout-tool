import { describe, it, expect } from 'vitest';
import { searchHelpEntries } from './helpSearch';
import type { HelpEntry } from '@/shared/help/helpEntry';

const entries: HelpEntry[] = [
  {
    id: 'feature/grid-editor/print-bed-size',
    kind: 'feature',
    titleKey: 'title.printBedSize',
    descriptionKey: 'description.printBedSize',
    keywordsKey: 'keywords.printBedSize',
    target: { surface: 'sidebar:physical-units', controlId: 'print-bed-size' },
  },
  {
    id: 'feature/shell/half-bin-mode',
    kind: 'feature',
    titleKey: 'title.halfBin',
    descriptionKey: 'description.halfBin',
    keywordsKey: 'keywords.halfBin',
    target: { surface: 'sidebar:grid-size', controlId: 'half-bin-mode' },
  },
  {
    id: 'shortcut/general/0',
    kind: 'shortcut',
    titleKey: 'shortcut.undo',
    descriptionKey: 'shortcut.undo',
    keys: 'Z',
    modifier: true,
  },
];

const translations: Record<string, string> = {
  'title.printBedSize': 'Print bed size',
  'description.printBedSize': 'Width and depth of the printer bed.',
  'keywords.printBedSize': 'bed|bed size|print bed|printer size|build plate',
  'title.halfBin': 'Half-bin mode',
  'description.halfBin': 'Enable half-unit grid increments.',
  'keywords.halfBin': 'half|half-bin|0.5|fractional',
  'shortcut.undo': 'Undo last change',
};

const t = (key: string) => translations[key] ?? key;

describe('searchHelpEntries', () => {
  it('returns empty array for an empty query', () => {
    expect(searchHelpEntries(entries, '', t)).toEqual([]);
    expect(searchHelpEntries(entries, '   ', t)).toEqual([]);
  });

  it('matches a synonym via keywords (the reported "bed size" case)', () => {
    const results = searchHelpEntries(entries, 'bed size', t);
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].entry.id).toBe('feature/grid-editor/print-bed-size');
  });

  it('matches a single-token query against keywords', () => {
    const results = searchHelpEntries(entries, 'bed', t);
    expect(results[0].entry.id).toBe('feature/grid-editor/print-bed-size');
  });

  it('respects word boundaries — "bed" should not match "embedded"', () => {
    const trickyEntries: HelpEntry[] = [
      {
        id: 'tip/embedded',
        kind: 'tip',
        titleKey: 'tip.embedded',
        descriptionKey: 'tip.embedded',
      },
    ];
    const localT = (key: string) =>
      key === 'tip.embedded' ? 'The embedded preview is interactive' : key;
    expect(searchHelpEntries(trickyEntries, 'bed', localT)).toEqual([]);
  });

  it('ranks title hits higher than description-only hits', () => {
    const localEntries: HelpEntry[] = [
      {
        id: 'feature/a',
        kind: 'tip',
        titleKey: 'a.title',
        descriptionKey: 'a.description',
      },
      {
        id: 'feature/b',
        kind: 'tip',
        titleKey: 'b.title',
        descriptionKey: 'b.description',
      },
    ];
    const localT = (key: string) => {
      const map: Record<string, string> = {
        'a.title': 'Print bed',
        'a.description': 'unrelated',
        'b.title': 'Other setting',
        'b.description': 'The print bed size is configurable here',
      };
      return map[key] ?? key;
    };
    const results = searchHelpEntries(localEntries, 'print bed', localT);
    expect(results[0].entry.id).toBe('feature/a');
  });

  it('requires every query token to match somewhere', () => {
    // "bed" matches; "xylophone" matches nothing — entry must be excluded.
    expect(searchHelpEntries(entries, 'bed xylophone', t)).toEqual([]);
  });

  it('supports prefix matching with at least 2 chars', () => {
    expect(searchHelpEntries(entries, 'frac', t)[0].entry.id).toBe('feature/shell/half-bin-mode');
  });

  it('falls back to id-path tokens for English queries with no translation hit', () => {
    const localT = (_key: string) => '';
    const results = searchHelpEntries(entries, 'half bin', localT);
    expect(results[0].entry.id).toBe('feature/shell/half-bin-mode');
  });

  it('matches shortcut entries by their key sequence (e.g. typing "z" finds Undo)', () => {
    const results = searchHelpEntries(entries, 'z', t);
    expect(results.some((r) => r.entry.id === 'shortcut/general/0')).toBe(true);
  });

  describe('with an open page', () => {
    const feature = (id: string, title: string, more: Partial<HelpEntry> = {}): HelpEntry =>
      ({
        id,
        kind: 'feature',
        titleKey: title,
        descriptionKey: title,
        target: { surface: 'x', controlId: id },
        ...more,
      }) as HelpEntry;
    const ids = (list: readonly HelpEntry[], query: string): string[] =>
      searchHelpEntries(list, query, t, 'designer').map(({ entry }) => entry.id);

    it('finds a setting by its extra words', () => {
      const lid = feature('a', 'Attachment', { words: 'hinge|flip lid' });
      expect(ids([lid], 'hinge')).toEqual(['a']);
      expect(ids([lid], 'flip lid')).toEqual(['a']);
    });

    it('does not mind accents', () => {
      expect(ids([feature('a', 'Étiquettes')], 'etiquette')).toEqual(['a']);
      expect(ids([feature('a', 'Etiquettes')], 'étiquette')).toEqual(['a']);
    });

    it('finds a word inside a text that has no spaces, but only there', () => {
      expect(ids([feature('a', '取り外し可能な仕切り板')], '仕切り')).toEqual(['a']);
      expect(ids([feature('a', 'Embedded')], 'bed')).toEqual([]);
    });

    it('puts the settings of the page first, and reads the description of only those', () => {
      const here = feature('here', 'Magnet holes', { routes: ['designer'] });
      const there = feature('there', 'Magnet holes', { routes: ['baseplate'] });
      expect(ids([there, here], 'magnet')).toEqual(['here', 'there']);
      const text = { descriptionKey: 'description.printBedSize' };
      expect(
        ids(
          [
            { ...there, ...text },
            { ...here, ...text },
          ],
          'printer'
        )
      ).toEqual(['here']);
    });

    it('puts a setting with exactly this name first', () => {
      const list = [feature('a', 'Wall connectors'), feature('b', 'Connectors')];
      expect(ids(list, 'connectors')).toEqual(['b', 'a']);
    });

    it('lists one of two that are the same setting: the one on this page', () => {
      const twin = 'bed';
      const there = feature('there', 'Bed', { routes: ['layout'], twin });
      const here = feature('here', 'Print bed', { routes: ['designer'], twin });
      expect(ids([there, here], 'bed')).toEqual(['here']);
      expect(ids([there], 'bed')).toEqual(['there']);
    });

    it('lists one of two rows that would read the same, and keeps one with another place', () => {
      const inTop = feature('top', 'Lid grip', { routes: ['designer'], place: ['Bins', 'Top'] });
      const again = feature('again', 'Lid grip', { routes: ['designer'], place: ['Bins', 'Top'] });
      const inText = feature('text', 'Lid grip', { routes: ['designer'], place: ['Bins', 'Text'] });
      expect(ids([inTop, again, inText], 'lid')).toEqual(['top', 'text']);
    });
  });
});
