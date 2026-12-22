import { describe, expect, it } from 'vitest';
import { renameSummary } from './renameSummary';

const t = (key: string, vars?: Readonly<Record<string, string | number>>): string =>
  vars === undefined ? key : `${key} ${JSON.stringify(vars)}`;

describe('renameSummary', () => {
  it('keeps the title of one rename', () => {
    expect(renameSummary('Garage drawer', { items: 1 }, t)).toEqual({ summary: 'Garage drawer' });
  });

  it('counts the items of a card', () => {
    expect(renameSummary('Garage drawer', { items: 3 }, t)).toEqual({
      summary: 'askAi.rename.titleSeveral {"count":3}',
    });
  });

  it('counts the items that renamed, and keeps the old names of the rest', () => {
    expect(renameSummary('Garage drawer', { items: 3, unsaved: ['Garage'] }, t)).toEqual({
      summary: 'askAi.rename.partial {"count":3,"done":2}',
      unsaved: ['Garage'],
    });
  });
});
