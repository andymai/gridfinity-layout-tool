import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { interpolate } from '../interpolate';
import en from './en';
import { lookupPlural } from '../plural';

const locales = readdirSync(__dirname)
  .filter((file) => file.endsWith('.json') && file !== 'en.json')
  .map((file): [string, Record<string, string>] => [
    file,
    JSON.parse(readFileSync(join(__dirname, file), 'utf-8')) as Record<string, string>,
  ]);

describe('translated strings', () => {
  it.each(locales)('%s names the layer limit', (_file, strings) => {
    expect(interpolate(strings['layers.maxLayersReached'], { max: 10 })).toContain('10');
  });
});

describe('Korean word for a bin', () => {
  it('names the bin in the warning about missing letters', () => {
    const warning = Object.fromEntries(locales)['ko.json']['binDesigner.type.missingGlyphs'];
    expect(warning).not.toContain('빈에');
    expect(warning).toContain('수납통에');
    expect(warning).toContain('{font}');
    expect(warning).toContain('{chars}');
  });
});

describe('donation link', () => {
  it.each([
    ['cs', 'Rada'],
    ['de', 'Tipp'],
    ['es', 'Consejo'],
    ['fr', 'Astuce'],
    ['it', 'Consiglio'],
    ['ja', 'ヒント'],
    ['ka', 'რჩევა'],
    ['ko', '팁'],
    ['nb', 'Tips'],
    ['nl', 'Tip'],
    ['pl', 'Wskazówka'],
    ['pt-BR', 'Dica'],
    ['sv', 'Tips'],
    ['uk', 'Підказка'],
    ['zh-CN', '提示'],
  ])('%s does not name the link with its word for advice, %s', (code, advice) => {
    const label = Object.fromEntries(locales)[`${code}.json`]['sidebar.tip'];
    expect(label).toBeTruthy();
    expect(label).not.toBe(advice);
  });
});

describe('name of the middle effort level of Ask AI', () => {
  const allStrings: Record<string, Record<string, string>> = {
    'en.json': en,
    ...Object.fromEntries(locales),
  };
  const sentences = [
    'askAi.free.leftStandard',
    'askAi.free.usedOwn',
    'askAi.free.usedByAll',
    'askAi.free.usedOnNetwork',
    'askAi.free.bothOut',
    'askAi.free.standardAnswers',
    'askAi.free.stoodIn',
    'askAi.credits.uses',
  ];
  const names = [
    ['en', 'Medium', 'standard'],
    ['cs', 'Střední', 'standard'],
    ['de', 'Mittel', 'standard'],
    ['es', 'Medio', 'estándar'],
    ['fr', 'Moyen', 'standard'],
    ['it', 'Medio', 'standard'],
    ['ja', 'ミディアム', '標準'],
    ['ka', 'საშუალო', 'სტანდარტ'],
    ['ko', '중간', '표준'],
    ['nb', 'Middels', 'standard'],
    ['nl', 'Gemiddeld', 'standaard'],
    ['pl', 'Średni', 'standard'],
    ['pt-BR', 'Médio', 'padr'],
    ['sv', 'Medel', 'standard'],
    ['uk', 'Середній', 'стандарт'],
    ['zh-CN', '中等', '标准'],
  ];

  it('covers each language', () => {
    expect(names.map(([code]) => `${code}.json`).sort()).toEqual(Object.keys(allStrings).sort());
  });

  it.each(names)('%s calls it %s, and no sentence says %s', (code, name, oldStem) => {
    const strings = allStrings[`${code}.json`];
    expect(strings['askAi.effort.standard']).toBe(name);

    for (const sentence of sentences) {
      const texts = Object.entries(strings).filter(
        ([key]) => key === sentence || key.startsWith(`${sentence}_`)
      );
      expect(texts, sentence).not.toEqual([]);
      const old = texts.filter(([, text]) =>
        text.replaceAll('{standard}', '').toLowerCase().includes(oldStem)
      );
      expect(old).toEqual([]);
    }
  });
});

describe('text of the empty question field of Ask AI', () => {
  const lists = [['en.ts', en] as [string, Record<string, string>], ...locales];

  it.each(lists)('%s keeps it within the longest heading of the first screen', (_file, strings) => {
    const headings = ['layout', 'designer', 'baseplate'].map(
      (tool) => strings[`askAi.empty.${tool}.title`].length
    );
    expect(strings['askAi.placeholder']).toBeTruthy();
    expect(strings['askAi.placeholder'].length).toBeLessThanOrEqual(Math.max(...headings));
  });

  it.each(lists)('%s keeps it short enough for the narrowest dock', (_file, strings) => {
    const longestThatFitsOneRow = 30;
    expect(strings['askAi.placeholder'].length).toBeLessThanOrEqual(longestThatFitsOneRow);
  });
});

describe('search keywords', () => {
  const lists = [['en.ts', en] as [string, Record<string, string>], ...locales];

  it.each(lists)('%s separates the keywords of each control with a pipe', (_file, strings) => {
    const commaLists = Object.entries(strings).filter(
      ([key, value]) => key.endsWith('.keywords') && /[,，、;；](?!\d)/.test(value)
    );
    expect(commaLists).toEqual([]);
  });
});

describe('plural families', () => {
  it.each([
    ['cs', 'layers.fillGaps', 'Vyplnit 2 mezery', 'Vyplnit 5 mezer'],
    ['pl', 'layers.fillGaps', 'Wypełnij 2 luki', 'Wypełnij 5 luk'],
    ['uk', 'layers.fillGaps', 'Заповнити 2 проміжки', 'Заповнити 5 проміжків'],
    [
      'cs',
      'layers.fillGapsTitle',
      'Vyplnit 2 prázdné buňky co největšími biny',
      'Vyplnit 5 prázdných buněk co největšími biny',
    ],
    [
      'pl',
      'layers.fillGapsTitle',
      'Wypełnij 2 puste komórki największymi pasującymi binami',
      'Wypełnij 5 pustych komórek największymi pasującymi binami',
    ],
    [
      'uk',
      'layers.fillGapsTitle',
      'Заповнити 2 порожні клітинки найбільшими бінами, що вміщаються',
      'Заповнити 5 порожніх клітинок найбільшими бінами, що вміщаються',
    ],
  ])('%s words %s for 2 apart from 5', (code, key, two, five) => {
    const strings = Object.fromEntries(locales)[`${code}.json`];
    const fill = (count: number) =>
      interpolate(lookupPlural(strings, code, key, count) ?? '', { count });
    expect(fill(2)).toBe(two);
    expect(fill(5)).toBe(five);
  });
});
