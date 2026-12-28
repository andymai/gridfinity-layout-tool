import { useToastStore } from '@/core/store/toast';
import type { TFunction } from '@/i18n';

const MAX_NAMES = 5;
const MAX_NAME_CHARS = 40;
const KEY = 'designs-left-out';

const short = (name: string): string =>
  name.length > MAX_NAME_CHARS ? `${name.slice(0, MAX_NAME_CHARS)}…` : name;

/** The names of the designs of a file that an import did not store, one for each design id. */
export function namesLeftOut(
  designs: readonly unknown[] = [],
  stored: ReadonlySet<string>
): string[] {
  const names = new Map<string | number, string>();
  for (const design of designs) {
    const { id, name } = (design ?? {}) as { readonly id?: unknown; readonly name?: unknown };
    if (typeof id === 'string' && stored.has(id)) continue;
    names.set(
      typeof id === 'string' ? id : names.size,
      typeof name === 'string' && name.trim() !== '' ? name : '?'
    );
  }
  return [...names.values()];
}

/**
 * Nothing else says that a design is not there, so the message stays until the person closes it
 * or the next import opens. Call it after each import, also when no design is left out.
 */
export function sayDesignsLeftOut(names: readonly string[] | undefined, t: TFunction): void {
  const { toasts, addToast, removeToast } = useToastStore.getState();
  if (!names || names.length === 0) {
    for (const { id, key } of toasts) if (key === KEY) removeToast(id);
    return;
  }
  const shown = names.slice(0, MAX_NAMES).map(short);
  const more = names.length - shown.length;
  if (more > 0) shown.push(t('layoutExport.moreDesigns', { count: more }));
  addToast({
    message: t('layouts.designsLeftOut', { count: names.length, names: shown.join(', ') }),
    type: 'error',
    duration: 0,
    key: KEY,
  });
}
