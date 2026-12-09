import type { TracedOutline } from '@/agent/reader/cutoutNew';

// A chat seldom has more photos than this, and each one holds the points of up to 12 outlines.
const KEPT_PHOTOS = 4;

const photos = new Map<string, ReadonlyMap<string, TracedOutline>>();
let revision = 0;

export function keepPhotoOutlines(key: string, tools: ReadonlyMap<string, TracedOutline>): void {
  if (photos.get(key) === tools) return;
  photos.delete(key);
  photos.set(key, tools);
  for (const oldest of [...photos.keys()].slice(0, -KEPT_PHOTOS)) photos.delete(oldest);
  revision++;
}

export function photoOutline(trace: string): TracedOutline | null {
  const [key, id] = trace.split('.');
  return photos.get(key)?.get(id) ?? null;
}

// A prepared pocket reads it to know that its outline is stale.
export const photoOutlinesRevision = (): number => revision;
