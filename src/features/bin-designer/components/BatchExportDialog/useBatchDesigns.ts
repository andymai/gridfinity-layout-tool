import { useEffect, useState } from 'react';
import { isOk } from '@/core/result';
import type { SavedDesign } from '@/features/bin-designer/types';
import { settleDesignSaves } from '@/features/bin-designer/hooks/designSaveGate';
import { listDesigns } from '@/features/bin-designer/storage/DesignerStorage';

/**
 * The chosen designs as they are saved, with the last edit of the open one in.
 * Null while they load, and an empty list when they could not be read.
 */
export function useBatchDesigns(ids: readonly string[]): readonly SavedDesign[] | null {
  const [designs, setDesigns] = useState<readonly SavedDesign[] | null>(null);
  useEffect(() => {
    let current = true;
    void settleDesignSaves()
      .then(listDesigns)
      .then((result) => {
        if (!current) return;
        const saved = new Map<string, SavedDesign>(
          isOk(result) ? result.value.map((design) => [design.id, design]) : []
        );
        setDesigns(ids.flatMap((id) => saved.get(id) ?? []));
      });
    return () => {
      current = false;
    };
  }, [ids]);
  return designs;
}
