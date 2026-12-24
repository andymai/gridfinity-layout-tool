import type { RenameTally } from '@/agent/client/history';
import type { TFunction } from '@/i18n';

export interface RenameSummary {
  readonly summary: string;
  readonly unsaved?: readonly string[];
}

/** One wording for a rename row, live or restored: the count of a batch, and the names that Apply left. */
export function renameSummary(
  title: string,
  { items, unsaved = [] }: RenameTally,
  t: TFunction
): RenameSummary {
  if (unsaved.length > 0) {
    return {
      summary: t('askAi.rename.partial', { count: items, done: items - unsaved.length }),
      unsaved,
    };
  }
  return { summary: items > 1 ? t('askAi.rename.titleSeveral', { count: items }) : title };
}
