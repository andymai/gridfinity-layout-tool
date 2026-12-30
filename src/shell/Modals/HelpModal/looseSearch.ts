/**
 * The Help window's second search, for a query that finds nothing word for word:
 * a phrase, or a word with a typing error. One word of the query is enough here.
 */

import type { Locale } from '@/i18n';
import type { TFunction } from '@/i18n/context';
import type { HelpEntry, HelpRoute } from '@/shared/help/helpEntry';
import { FILLER_WORDS } from './fillerWords';
import {
  resolveEntryFields,
  SCORE,
  searchHelpEntries,
  tokenize,
  UNSPACED,
  withoutRepeats,
  type RankedEntry,
} from './helpSearch';

export const MAX_LOOSE_ROWS = 8;
/** Keeps a guessed word below a right one, also when only the guess is on the open page. */
const GUESS = 0.15;

const ONLY_LETTERS = /^[\p{L}\p{M}]+$/u;
const HANGUL = /^\p{sc=Hangul}+$/u;

const leastLetters = (word: string): number =>
  UNSPACED.test(word) ? 1 : HANGUL.test(word) ? 2 : 3;

const isTelling = (word: string, filler: ReadonlySet<string>): boolean =>
  ONLY_LETTERS.test(word) && word.length >= leastLetters(word) && !filler.has(word);

/** "Magnets" also means "magnet", and a Korean word can carry its particle. */
function hasEnding(word: string, token: string): boolean {
  if (!word.startsWith(token)) return false;
  if (HANGUL.test(token)) return token.length >= 2;
  return token.length >= 3 && word.length - token.length <= (token.length > 3 ? 2 : 1);
}

type Match = 'whole' | 'part';
function matchOf(word: string, token: string): Match | null {
  if (token === word || hasEnding(word, token)) return 'whole';
  const isPart =
    token.startsWith(word) ||
    (UNSPACED.test(word) && token.includes(word)) ||
    (UNSPACED.test(token) && word.includes(token));
  return isPart ? 'part' : null;
}

/** How many letters are wrong, missing, extra or swapped with the next one. */
function typingErrors(a: string, b: string): number {
  let beforeLast: number[] = [];
  let last = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const wrong = a[i - 1] === b[j - 1] ? 0 : 1;
      let least = Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + wrong);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        least = Math.min(least, beforeLast[j - 2] + 1);
      }
      row.push(least);
    }
    beforeLast = last;
    last = row;
  }
  return last[b.length];
}

function errorsAllowed(word: string): number {
  if (UNSPACED.test(word) || word.length < 4) return 0;
  return word.length < 8 ? 1 : 2;
}

/** The known words with the same first letter that are the fewest errors away from this one. */
function nearestWords(word: string, vocabulary: ReadonlySet<string>): string[] {
  let fewest = errorsAllowed(word);
  if (fewest === 0) return [];
  let nearest: string[] = [];
  for (const token of vocabulary) {
    if (token[0] !== word[0] || Math.abs(token.length - word.length) > fewest) continue;
    const errors = typingErrors(word, token);
    if (errors > fewest) continue;
    if (errors < fewest) nearest = [];
    fewest = errors;
    nearest.push(token);
  }
  return nearest;
}

interface Hit {
  readonly title: number;
  readonly keyword: number;
}

/** What each known word is worth for a word of the query. Guesses only when it has no match. */
function hitsOf(word: string, vocabulary: ReadonlySet<string>): ReadonlyMap<string, Hit> {
  const hits = new Map<string, Hit>();
  const add = (meant: string, share: number): void => {
    for (const token of vocabulary) {
      const match = matchOf(meant, token);
      if (!match) continue;
      const whole = match === 'whole';
      const hit = {
        title: share * (whole ? SCORE.TITLE_FULL : SCORE.TITLE_PREFIX),
        keyword: share * (whole ? SCORE.KEYWORD_FULL : SCORE.KEYWORD_PREFIX),
      };
      if (hit.title > (hits.get(token)?.title ?? 0)) hits.set(token, hit);
    }
  };
  add(word, 1);
  if (hits.size === 0) {
    for (const meant of nearestWords(word, vocabulary)) add(meant, GUESS);
  }
  return hits;
}

function looseSearch<E extends HelpEntry>(
  entries: readonly E[],
  query: string,
  t: TFunction,
  page: HelpRoute,
  locale: Locale
): RankedEntry<E>[] {
  const filler = new Set(tokenize(`${FILLER_WORDS.en} ${FILLER_WORDS[locale]}`));
  const words = [...new Set(tokenize(query))].filter((word) => isTelling(word, filler));
  if (words.length === 0) return [];
  const rows = entries.map((entry) => ({ entry, ...resolveEntryFields(entry, t) }));
  const vocabulary = new Set(rows.flatMap(({ title, keywords }) => [...title, ...keywords]));
  for (const word of filler) vocabulary.delete(word);
  const hits = words.map((word) => hitsOf(word, vocabulary));

  const found = rows.flatMap(({ entry, title, keywords }) => {
    const scores = hits
      .map((hit) =>
        Math.max(
          0,
          ...title.map((token) => hit.get(token)?.title ?? 0),
          ...keywords.map((token) => hit.get(token)?.keyword ?? 0)
        )
      )
      .filter((score) => score > 0);
    if (scores.length === 0) return [];
    const onPage = entry.routes?.includes(page) ? SCORE.THIS_PAGE : 0;
    const score = scores.reduce((sum, each) => sum + each, onPage);
    const wholeTitle = title.every((token) => hits.some((hit) => hit.has(token)));
    return [{ entry, score, matched: scores.length, wholeTitle }];
  });
  found.sort(
    (a, b) =>
      b.matched - a.matched || b.score - a.score || Number(b.wholeTitle) - Number(a.wholeTitle)
  );
  return withoutRepeats(found, t, page).slice(0, MAX_LOOSE_ROWS);
}

/** What the Help window lists: the entries with every word of the query, or else the nearest. */
export function findHelpEntries<E extends HelpEntry>(
  entries: readonly E[],
  query: string,
  t: TFunction,
  page: HelpRoute,
  locale: Locale
): RankedEntry<E>[] {
  const found = searchHelpEntries(entries, query, t, page);
  return found.length > 0 ? found : looseSearch(entries, query, t, page, locale);
}
