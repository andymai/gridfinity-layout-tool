import { designId as toDesignId } from '@/core/types';
import type { DesignId } from '@/core/types';
import { RESTORED_DESIGNS_KEY, UNSYNCED_RESTORES_KEY } from '@/core/storage/storageKeys';
import { isRecord } from '@/shared/utils/isRecord';

const MAX_KEPT = 500;

/** What the last open of a link wrote for one of its designs. */
interface RestoredDesign {
  /** 0 for the id made from the link, more for a copy beside a changed design. */
  readonly copy: number;
  /** Each edit that syncs moves it, and a migration or a new thumbnail does not. */
  readonly updatedAt: string;
}

function read(): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(RESTORED_DESIGNS_KEY) ?? '{}');
    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function lastRestored(id: DesignId): RestoredDesign | null {
  const noted = read()[id];
  if (!isRecord(noted)) return null;
  const { copy, updatedAt } = noted;
  return typeof copy === 'number' && typeof updatedAt === 'string' ? { copy, updatedAt } : null;
}

export function noteRestored(id: DesignId, restored: RestoredDesign): void {
  const kept = Object.entries(read())
    .filter(([key]) => key !== id)
    .slice(1 - MAX_KEPT);
  try {
    localStorage.setItem(
      RESTORED_DESIGNS_KEY,
      JSON.stringify(Object.fromEntries([...kept, [id, restored]]))
    );
  } catch {
    // Without the note, the design counts as changed, so nothing is lost.
  }
}

export function linkCopyId(id: DesignId, copy: number): DesignId {
  if (copy === 0) return id;
  return toDesignId(`${id}_sent${copy === 1 ? '' : copy}`);
}

export function linkDesignId(id: DesignId): DesignId {
  return toDesignId(id.replace(/_sent\d*$/, ''));
}

function readUnsynced(): Map<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(UNSYNCED_RESTORES_KEY) ?? '{}');
    return new Map(isRecord(parsed) ? Object.entries(parsed) : []);
  } catch {
    return new Map();
  }
}

function keepUnsynced(unsynced: ReadonlyMap<string, unknown>): void {
  try {
    const kept = Object.fromEntries([...unsynced].slice(-MAX_KEPT));
    localStorage.setItem(UNSYNCED_RESTORES_KEY, JSON.stringify(kept));
  } catch {
    return;
  }
}

export const unsyncedRestores = (): DesignId[] => [...readUnsynced().keys()].map(toDesignId);

export function layoutsFromHere(id: DesignId): string[] {
  const layoutIds = readUnsynced().get(id);
  return Array.isArray(layoutIds)
    ? layoutIds.filter((layoutId: unknown) => typeof layoutId === 'string')
    : [];
}

export function noteUnsynced(id: DesignId, layoutIds: readonly string[] = []): void {
  const all = new Set([...layoutsFromHere(id), ...layoutIds]);
  keepUnsynced(readUnsynced().set(id, [...all]));
}

export function forgetUnsynced(id: DesignId): void {
  const unsynced = readUnsynced();
  if (unsynced.delete(id)) keepUnsynced(unsynced);
}
