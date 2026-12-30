/**
 * Token-based search for the Help modal. Matches the user's query against
 * entry titles, keyword synonyms, descriptions, and id paths — ranking
 * title hits highest and id-path hits lowest (the latter exists as an
 * English-fallback safety net).
 *
 * Word-boundary matching is intentional: "bed" must match "print bed size"
 * but not "embedded". Tokens match by prefix within word boundaries so
 * partial typing ("set" → "settings") still ranks.
 */

import type { TFunction } from '@/i18n/context';
import { KEYWORDS_DELIMITER, type HelpEntry, type HelpRoute } from '@/shared/help/helpEntry';

export const SCORE = {
  TITLE_FULL: 100,
  TITLE_PREFIX: 85,
  KEYWORD_FULL: 80,
  KEYWORD_PREFIX: 50,
  DESCRIPTION: 25,
  ID_PATH: 10,
  THIS_PAGE: 30,
  WHOLE_TITLE: 20,
} as const;

const TOKEN_BOUNDARY = /[\s\-_/,.;:!?()[\]{}'’"]+/g;

/** Without accents, so "etiquette" finds "étiquette". */
export function tokenize(input: string): string[] {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .normalize('NFC')
    .toLowerCase()
    .split(TOKEN_BOUNDARY)
    .filter((token) => token.length > 0);
}

// Chinese and Japanese put no space between words, so a word can start anywhere.
export const UNSPACED = /\p{sc=Han}|[\p{sc=Hiragana}\p{sc=Katakana}]{2}/u;

function scoreTokenAgainstField(
  queryToken: string,
  fieldTokens: readonly string[],
  fullScore: number,
  prefixScore: number
): number {
  let best = 0;
  const inside = UNSPACED.test(queryToken);
  for (const token of fieldTokens) {
    if (token === queryToken) {
      best = Math.max(best, fullScore);
    } else if (
      (token.startsWith(queryToken) && queryToken.length >= 2) ||
      (inside && token.includes(queryToken))
    ) {
      best = Math.max(best, prefixScore);
    }
  }
  return best;
}

interface ResolvedEntryFields {
  title: string[];
  keywords: string[];
  description: string[];
  idPath: string[];
}

export function resolveEntryFields(entry: HelpEntry, t: TFunction): ResolvedEntryFields {
  const title = tokenize(t(entry.titleKey));
  const description = tokenize(t(entry.descriptionKey));
  const idPath = tokenize(entry.id.replace(/[-_/]/g, ' '));
  const keywords = entry.keywordsKey
    ? tokenize(t(entry.keywordsKey).split(KEYWORDS_DELIMITER).join(' '))
    : [];
  if (entry.words) keywords.push(...tokenize(entry.words.split(KEYWORDS_DELIMITER).join(' ')));

  // Shortcut entries also match on their key sequences ("Z" finds Undo) — the
  // old substring-based search supported this; the new tokenized search must
  // preserve it. Treated as keyword-strength signals.
  if (entry.kind === 'shortcut') {
    const keyTokens = (Array.isArray(entry.keys) ? entry.keys : [entry.keys]).flatMap(tokenize);
    keywords.push(...keyTokens);
  }
  return { title, keywords, description, idPath };
}

export interface RankedEntry<E extends HelpEntry = HelpEntry> {
  entry: E;
  score: number;
}

const isOn = (entry: HelpEntry, page: HelpRoute | undefined): boolean =>
  !page || !entry.routes || entry.routes.includes(page);

/** With a `page`, its own settings rank higher, and the rest have to match by a name or a word. */
export function searchHelpEntries<E extends HelpEntry>(
  entries: readonly E[],
  query: string,
  t: TFunction,
  page?: HelpRoute
): RankedEntry<E>[] {
  const queryTokens = tokenize(query);
  if (queryTokens.length === 0) return [];

  const ranked: RankedEntry<E>[] = [];

  for (const entry of entries) {
    const fields = resolveEntryFields(entry, t);
    const here = isOn(entry, page);
    let score = page && here ? SCORE.THIS_PAGE : 0;
    if (fields.title.join(' ') === queryTokens.join(' ')) score += SCORE.WHOLE_TITLE;
    let matchedAllTokens = true;

    for (const queryToken of queryTokens) {
      const tokenScore = Math.max(
        scoreTokenAgainstField(queryToken, fields.title, SCORE.TITLE_FULL, SCORE.TITLE_PREFIX),
        scoreTokenAgainstField(
          queryToken,
          fields.keywords,
          SCORE.KEYWORD_FULL,
          SCORE.KEYWORD_PREFIX
        ),
        scoreTokenAgainstField(
          queryToken,
          fields.description,
          here ? SCORE.DESCRIPTION : 0,
          here ? SCORE.DESCRIPTION : 0
        ),
        scoreTokenAgainstField(queryToken, fields.idPath, SCORE.ID_PATH, SCORE.ID_PATH)
      );

      if (tokenScore === 0) {
        matchedAllTokens = false;
        break;
      }
      score += tokenScore;
    }

    if (matchedAllTokens && score > 0) {
      ranked.push({ entry, score });
    }
  }

  ranked.sort((a, b) => b.score - a.score);
  return withoutRepeats(ranked, t, page);
}

/** One row for a setting that several pages share, and one for entries that would read the same. */
export function withoutRepeats<E extends HelpEntry, R extends RankedEntry<E>>(
  ranked: readonly R[],
  t: TFunction,
  page?: HelpRoute
): R[] {
  const shown = new Map<string, E>();
  for (const { entry } of [...ranked].sort(
    (a, b) => Number(isOn(b.entry, page)) - Number(isOn(a.entry, page))
  )) {
    if (entry.twin && !shown.has(entry.twin)) shown.set(entry.twin, entry);
  }
  const rows = new Set<string>();
  return ranked.filter(({ entry }) => {
    if (entry.twin && shown.get(entry.twin) !== entry) return false;
    if (!entry.place) return true;
    const row = [entry.titleKey, ...entry.place].map((key) => t(key)).join('\n');
    return !rows.has(row) && rows.add(row);
  });
}
