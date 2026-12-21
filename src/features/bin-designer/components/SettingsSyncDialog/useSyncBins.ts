import { useEffect, useState } from 'react';
import { isErr } from '@/core/result';
import { useLatestRef } from '@/shared/hooks';
import { listDesigns } from '@/features/bin-designer/storage/DesignerStorage';
import { settleDesignSaves } from '@/features/bin-designer/hooks/designSaveGate';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import type { BinParams, SavedDesign } from '@/features/bin-designer/types';
import { isBinDesign } from '@/features/bin-designer/utils/designKind';

/** Stands for the open design until its first save. It can be copied from, never to. */
export const UNSAVED_ID = 'unsaved';

export interface SyncBin {
  readonly id: string;
  readonly name: string;
  readonly params: BinParams;
  /** The saved row, absent for the open design before its first save. */
  readonly saved?: SavedDesign;
  /** The design that a variant follows. A variant whose parent is gone has none. */
  readonly parent?: { readonly id: string; readonly name: string };
}

export interface SyncBins {
  readonly bins: readonly SyncBin[];
  readonly openId: string | null;
}

/** The bins as the dialog reads them, after the saves that wait. Null when a save or the read fails. */
export async function readSyncBins(): Promise<SyncBins | null> {
  if (!(await settleDesignSaves())) return null;
  const listed = await listDesigns();
  if (isErr(listed)) return null;
  const saved = listed.value.filter(isBinDesign);
  const byId = new Map(saved.map((design) => [String(design.id), design]));
  const bins: SyncBin[] = saved.map((design) => {
    const parent = design.variantOf === undefined ? undefined : byId.get(String(design.variantOf));
    return {
      id: String(design.id),
      name: design.name,
      params: design.params,
      saved: design,
      ...(parent && { parent: { id: String(parent.id), name: parent.name } }),
    };
  });
  const { itemKind, currentDesignId, designName, params } = useDesignerStore.getState();
  if (itemKind !== 'bin') return { bins, openId: null };
  if (currentDesignId !== null) {
    return { bins, openId: byId.has(currentDesignId) ? currentDesignId : null };
  }
  return { bins: [{ id: UNSAVED_ID, name: designName, params }, ...bins], openId: UNSAVED_ID };
}

/** The bins to copy between, read once the open design is saved; null until then. */
export function useSyncBins(onFail: () => void): SyncBins | null {
  const [bins, setBins] = useState<SyncBins | null>(null);
  const onFailRef = useLatestRef(onFail);
  useEffect(() => {
    let cancelled = false;
    void readSyncBins().then((read) => {
      if (cancelled) return;
      if (read === null) onFailRef.current();
      else setBins(read);
    });
    return () => {
      cancelled = true;
    };
  }, [onFailRef]);
  return bins;
}
