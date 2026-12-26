import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { CheckFinding } from '@/agent/contract';
import { STARTER_IDS } from '@/agent/contract/askFacts';
import type { AskAiSituation } from '../adapter';
import type { AskAiMode } from './askAiMode';
import { DOCS_LINKS, fixesOf, startersFor } from './starters';

const NONE: ReadonlySet<string> = new Set();
const shown = (
  mode: AskAiMode,
  situation: AskAiSituation,
  unfit: ReadonlySet<string> = NONE,
  fixes: ReturnType<typeof fixesOf> = null
) => {
  const { requests, docs } = startersFor(mode, situation, unfit, fixes);
  return { requests: requests.map(({ id }) => id), docs };
};
const warning = (code: CheckFinding['code']): CheckFinding => ({ code, severity: 'warning' });

describe('startersFor', () => {
  it('gives two requests that change the work, and one page of the docs', () => {
    expect(shown('layout', 'empty')).toEqual({ requests: ['fill', 'add'], docs: ['drawerFit'] });
    expect(shown('layout', 'default')).toEqual({ requests: ['fillRest', 'add'], docs: ['margin'] });
    expect(shown('layout', 'stash')).toEqual({ requests: ['stash', 'add'], docs: ['margin'] });
    expect(shown('designer', 'default').requests).toEqual(['scoop', 'compartments']);
    expect(shown('designer', 'pockets').requests).toEqual(['pack', 'fingerAccess']);
    expect(shown('designer', 'pockets', new Set(['pack'])).requests).toEqual([
      'fingerAccess',
      'spacePockets',
    ]);
    expect(shown('baseplate', 'split')).toEqual({
      requests: ['joinPieces', 'magnets'],
      docs: ['split'],
    });
  });

  it('puts a fix first when the checks found something, after what the state itself needs', () => {
    const fixes = fixesOf([warning('binsOverlap')]);
    expect(shown('layout', 'default', NONE, fixes).requests).toEqual(['fix', 'fillRest']);
    expect(shown('layout', 'stash', NONE, fixes).requests).toEqual(['stash', 'fix']);
    // The grid of an empty layout can already be larger than the measured drawer.
    expect(shown('layout', 'empty', NONE, fixes).requests).toEqual(['fix', 'fill']);
    expect(shown('designer', 'failed', NONE, fixes).requests).toEqual(['fixBin']);
  });

  it('offers nothing that the work already has, and more docs in its place', () => {
    const { requests, docs } = shown(
      'designer',
      'default',
      new Set(['scoop', 'toolSet', 'labelTab'])
    );
    expect(requests).toEqual(['compartments']);
    expect(docs).toHaveLength(2);
  });

  it('offers no change of the work where there is none that Ask AI can change', () => {
    expect(shown('layout', 'other').requests).toEqual(['plan']);
    expect(shown('designer', 'other').requests).toEqual(['newBin']);
    expect(shown('baseplate', 'other')).toEqual({
      requests: [],
      docs: ['split', 'magnets', 'join'],
    });
  });

  it('keeps three rows when the work has every change already', () => {
    const all = new Set<string>(STARTER_IDS);
    const usual = [
      ['designer', 'default'],
      ['baseplate', 'default'],
      ['baseplate', 'split'],
    ] as const;
    for (const [mode, situation] of usual) {
      expect(startersFor(mode, situation, all, null).docs).toHaveLength(3);
    }
  });

  it("falls back to the tool's usual set for a situation of another tool", () => {
    expect(shown('baseplate', 'pockets')).toEqual(shown('baseplate', 'default'));
  });
});

describe('fixesOf', () => {
  it('counts what Ask AI can fix, and names pockets when there is nothing else', () => {
    expect(fixesOf([warning('pocketThinWall'), warning('pocketsMeet')])).toEqual({
      count: 2,
      of: 'pockets',
    });
    expect(fixesOf([warning('pocketThinWall'), warning('lidIssue')])).toEqual({
      count: 2,
      of: 'problems',
    });
  });

  it('leaves out findings that are facts, not faults', () => {
    const facts = (
      [
        'binsInStash',
        'binsSplitForBed',
        'needsSplit',
        'pocketsUnchecked',
        'pocketsTooMany',
      ] as const
    ).map(warning);
    expect(fixesOf(facts)).toBeNull();
    expect(fixesOf([...facts, warning('binsOverlap')])?.count).toBe(1);
    expect(fixesOf([])).toBeNull();
  });
});

describe('the docs links', () => {
  // As VitePress makes the anchor of a heading.
  const slug = (heading: string): string =>
    heading
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s-]/gu, '')
      .trim()
      .replace(/\s+/g, '-');

  it('lead to a page and a heading that exist', () => {
    for (const { href } of Object.values(DOCS_LINKS)) {
      const [page, anchor] = href.replace('/docs/', '').split('#');
      const file = resolve('apps/docs', `${page}.md`);
      expect(existsSync(file), href).toBe(true);
      if (anchor === undefined) continue;
      const headings = [...readFileSync(file, 'utf8').matchAll(/^#+ (.+)$/gm)].map((m) =>
        slug(m[1])
      );
      expect(headings, href).toContain(anchor);
    }
  });
});
