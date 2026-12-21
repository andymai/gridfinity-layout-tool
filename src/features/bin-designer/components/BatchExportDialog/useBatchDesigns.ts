import { useEffect, useState } from 'react';
import { isOk } from '@/core/result';
import type { SavedDesign } from '@/features/bin-designer/types';
import { settleDesignSaves } from '@/features/bin-designer/hooks/designSaveGate';
import { listDesigns } from '@/features/bin-designer/storage/DesignerStorage';

/**
 * The chosen designs with the last edit of the open one in. Null while they
 * load, `unsaved` when that edit could not be written, so its stored settings
 * are older than the screen, and an empty list when they could not be read.
 */
export function useBatchDesigns(ids: readonly string[]): readonly SavedDesign[] | 'unsaved' | null {
  const [designs, setDesigns] = useState<readonly SavedDesign[] | 'unsaved' | null>(null);
  useEffect(() => {
    let current = true;
    void settleDesignSaves().then(async (saved) => {
      if (!saved) {
        if (current) setDesigns('unsaved');
        return;
      }
      const result = await listDesigns();
      if (!current) return;
      const stored = new Map<string, SavedDesign>(
        isOk(result) ? result.value.map((design) => [design.id, design]) : []
      );
      setDesigns(ids.flatMap((id) => stored.get(id) ?? []));
    });
    return () => {
      current = false;
    };
  }, [ids]);
  return designs;
}
