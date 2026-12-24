import type { WhatsNewEntry, WhatsNewKind } from '@/features/whats-new';

export interface PublicWhatsNewEntry {
  readonly id: string;
  readonly date: string;
  readonly kind: WhatsNewKind | undefined;
  readonly title: string;
  readonly body: string | undefined;
}

export interface PublicWhatsNewMonth {
  readonly id: string;
  readonly label: string;
  readonly entries: readonly PublicWhatsNewEntry[];
}

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export const KIND_LABELS: Readonly<Record<WhatsNewKind, string>> = {
  new: 'New',
  improved: 'Improved',
  fixed: 'Fixed',
};

function monthOf(date: string): { id: string; label: string } {
  const [year = '', month = ''] = date.split('-');
  const index = Number(month) - 1;
  if (!/^\d{4}$/.test(year) || !Number.isInteger(index) || index < 0 || index >= MONTHS.length)
    throw new Error(`What's new: "${date}" is not a YYYY-MM-DD date`);
  const name = MONTHS[index];
  return { id: `${name.toLowerCase()}-${year}`, label: `${name} ${year}` };
}

export function utcDay(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function publicWhatsNew(
  entries: readonly WhatsNewEntry[],
  today: string
): PublicWhatsNewMonth[] {
  const shown = entries
    .filter((e) => e.labs === undefined && (e.showFrom === undefined || e.showFrom <= today))
    .map((e, order) => ({ e, order }))
    .sort((a, b) => (a.e.date === b.e.date ? a.order - b.order : a.e.date < b.e.date ? 1 : -1));

  const months: { id: string; label: string; entries: PublicWhatsNewEntry[] }[] = [];
  for (const { e } of shown) {
    const month = monthOf(e.date);
    let group = months.at(-1);
    if (group?.id !== month.id) {
      group = { ...month, entries: [] };
      months.push(group);
    }
    group.entries.push({
      id: e.id,
      date: e.date,
      kind: e.kind,
      title: e.title.en,
      body: e.body?.en,
    });
  }
  return months;
}
