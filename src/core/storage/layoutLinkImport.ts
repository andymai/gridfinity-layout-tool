import { isOk } from '@/core/result';
import type { Layout } from '@/core/types';
import { decodeLayoutLink } from '@/shared/plan/layoutLink';
import { importLayoutJSON } from './ShareService';
import { PLAN_LINK_NEEDS_UPDATE } from './shareUrl';

/**
 * Imports the layout file in a `#layout=` link like any shared layout, which
 * validates it and gives it fresh ids. Loaded on demand: layout links are
 * rare, and startup stays small.
 */
export async function importLayoutLink(
  value: string
): Promise<{ layout: Layout | null; errors: string[] }> {
  const decoded = await decodeLayoutLink(value);
  if (isOk(decoded)) return importLayoutJSON(decoded.value);
  const { kind } = decoded.error;
  if (kind === 'newer-version') return { layout: null, errors: [PLAN_LINK_NEEDS_UPDATE] };
  return {
    layout: null,
    errors: [
      kind === 'unsupported'
        ? 'This browser cannot open layout links. Update the browser and try again.'
        : 'The layout link is damaged.',
    ],
  };
}
