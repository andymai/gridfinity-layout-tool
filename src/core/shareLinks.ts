import type { CloudShareInfo, ShareLink } from '@/core/types';

export function linksOf(share: CloudShareInfo | undefined): ShareLink[] {
  if (!share) return [];
  const { others = [], ...shown } = share;
  return [shown, ...others];
}

export function joinLinks(links: readonly ShareLink[]): CloudShareInfo | undefined {
  const seen = new Set<string>();
  const [shown, ...others] = [...links]
    .sort((a, b) => b.sharedAt - a.sharedAt)
    .filter(({ id }) => !seen.has(id) && seen.add(id));
  if (links.length === 0) return undefined;
  return others.length > 0 ? { ...shown, others } : shown;
}
