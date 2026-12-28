import type { DesignId } from '@/core/types';
import { RESTORED_DESIGNS_KEY } from '@/core/storage/storageKeys';
import { djb2 } from '@/shared/utils/djb2';

const MAX_KEPT = 500;

interface DesignContent {
  readonly name: string;
  readonly params?: unknown;
  readonly kind?: string;
  readonly envelope?: unknown;
  readonly structure?: unknown;
  readonly exportFileNameConfig?: unknown;
}

function read(): Record<string, string> {
  try {
    const raw = localStorage.getItem(RESTORED_DESIGNS_KEY);
    const parsed: unknown = raw === null ? null : JSON.parse(raw);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, string>)
      : {};
  } catch {
    return {};
  }
}

function fingerprint(design: DesignContent): string {
  const { name, params, kind, envelope, structure, exportFileNameConfig } = design;
  return djb2(
    JSON.stringify([name, params, kind, envelope, structure, exportFileNameConfig ?? null])
  );
}

function write(fingerprints: Record<string, string>): boolean {
  try {
    localStorage.setItem(RESTORED_DESIGNS_KEY, JSON.stringify(fingerprints));
    return true;
  } catch {
    return false;
  }
}

export function noteRestoredDesign(id: DesignId, design: DesignContent): boolean {
  const kept = Object.entries(read())
    .filter(([key]) => key !== id)
    .slice(-(MAX_KEPT - 1));
  return write(Object.fromEntries([...kept, [id, fingerprint(design)]]));
}

export function isRestoredAsIs(
  id: DesignId,
  stored: DesignContent,
  incoming: DesignContent
): boolean {
  const current = fingerprint(stored);
  return current === read()[id] || current === fingerprint(incoming);
}
