import { describe, expect, it } from 'vitest';
import type { WhatsNewEntry } from '@/features/whats-new';
import { WHATS_NEW_ENTRIES } from '@/features/whats-new/entries';
import { publicWhatsNew } from './whatsNew';

function entry(id: string, date: string, extra: Partial<WhatsNewEntry> = {}): WhatsNewEntry {
  return {
    id,
    date,
    kind: 'new',
    title: { en: `Title ${id}` },
    body: { en: `Body ${id}` },
    ...extra,
  };
}

function ids(entries: readonly WhatsNewEntry[], today = '2026-12-31'): string[] {
  return publicWhatsNew(entries, today).flatMap((month) => month.entries.map((e) => e.id));
}

describe('publicWhatsNew', () => {
  it('excludes an entry shown from a later day and keeps one shown from today', () => {
    const entries = [
      entry('future', '2026-12-10', { showFrom: '2026-12-14' }),
      entry('today', '2026-12-10', { showFrom: '2026-12-13' }),
      entry('past', '2026-12-09', { showFrom: '2026-12-01' }),
    ];
    expect(ids(entries, '2026-12-13')).toEqual(['today', 'past']);
  });

  it('excludes a Labs entry', () => {
    const entries = [entry('public', '2026-12-10'), entry('lab', '2026-12-11', { labs: 'places' })];
    expect(ids(entries)).toEqual(['public']);
  });

  it('sorts newest first and keeps the source order for equal dates', () => {
    const entries = [
      entry('older', '2026-11-02'),
      entry('same-a', '2026-12-05'),
      entry('newest', '2026-12-20'),
      entry('same-b', '2026-12-05'),
      entry('same-c', '2026-12-05'),
    ];
    expect(ids(entries)).toEqual(['newest', 'same-a', 'same-b', 'same-c', 'older']);
  });

  it('groups by month across a year boundary', () => {
    const entries = [
      entry('nov', '2025-11-30'),
      entry('jan-a', '2026-01-02'),
      entry('dec', '2025-12-31'),
      entry('jan-b', '2026-01-01'),
    ];
    const months = publicWhatsNew(entries, '2026-12-31');
    expect(months.map((m) => [m.label, m.entries.map((e) => e.id)])).toEqual([
      ['January 2026', ['jan-a', 'jan-b']],
      ['December 2025', ['dec']],
      ['November 2025', ['nov']],
    ]);
  });

  it('keeps only the English text and leaves out a missing body and kind', () => {
    const entries: WhatsNewEntry[] = [
      {
        id: 'bare',
        date: '2026-12-01',
        title: { en: 'Bare', de: 'Nackt' },
        featured: true,
        action: { kind: 'askAi' },
      },
      entry('full', '2026-11-30', { kind: 'fixed', body: { en: 'Fixed it', fr: 'Corrigé' } }),
    ];
    const items = publicWhatsNew(entries, '2026-12-31').flatMap((m) => m.entries);
    expect(items).toEqual([
      { id: 'bare', date: '2026-12-01', kind: undefined, title: 'Bare', body: undefined },
      { id: 'full', date: '2026-11-30', kind: 'fixed', title: 'Title full', body: 'Fixed it' },
    ]);
  });

  it('lists the real entries with unique ids', () => {
    const listed = ids(WHATS_NEW_ENTRIES, '2026-12-13');
    expect(listed.length).toBeGreaterThan(0);
    expect(new Set(listed).size).toBe(listed.length);
  });
});
