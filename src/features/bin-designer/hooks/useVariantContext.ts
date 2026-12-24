/**
 * What the designer needs to know about the open design's variant relationship.
 *
 * Read from storage rather than held in the designer store: the overrides are
 * the variant's persisted truth, not editing state, and they change only
 * through the storage actions that also rewrite `params`.
 */

import { abandon } from '@/shared/utils/abandon';
import { useCallback, useEffect, useState } from 'react';
import { isOk } from '@/core/result';
import { designId as toDesignId } from '@/core/types';
import type { DesignId } from '@/core/types';
import type { BinParams, DesignOverrides, OrphanedOverride } from '@/features/bin-designer/types';
import { loadDesign } from '@/features/bin-designer/storage/DesignerStorage';
import { useDesignerStore } from '@/features/bin-designer/store';
import { applyOverrides } from '@/shared/utils/applyOverrides';

export interface VariantContext {
  readonly isVariant: boolean;
  readonly parentId: DesignId | null;
  readonly parentName: string;
  /** The parent's current params, the baseline every inherited value comes from. */
  readonly parentParams: BinParams | null;
  readonly overrides: DesignOverrides;
  /** Overrides naming a cutout the parent no longer has. */
  readonly orphans: readonly OrphanedOverride[];
  readonly isLoading: boolean;
  readonly reload: () => void;
}

const NONE: Omit<VariantContext, 'reload' | 'isLoading'> = {
  isVariant: false,
  parentId: null,
  parentName: '',
  parentParams: null,
  overrides: {},
  orphans: [],
};

export function useVariantContext(currentDesignId: string | null): VariantContext {
  // Keyed by the design it describes rather than carrying a separate loading
  // flag. `isLoading` is then true from the instant the open design changes,
  // including the very first render, with no synchronous setState in the
  // effect. A plain boolean could only be raised INSIDE the effect, leaving a
  // render where a variant still reports as an ordinary design and its panel is
  // editable, which is the window the inert guard exists to close.
  const [resolved, setResolved] = useState<{
    forId: string | null;
    context: Omit<VariantContext, 'reload' | 'isLoading'>;
  }>({ forId: null, context: NONE });
  const [generation, setGeneration] = useState(0);
  // Detaching reloads the open design under the same id, and each caller has its own copy of this.
  const session = useDesignerStore((s) => s.designSession);

  const reload = useCallback(() => {
    setGeneration((n) => n + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    // Read through a function so a check after an await is not narrowed by the
    // check before it.
    const isCancelled = (): boolean => controller.signal.aborted;

    // Every write happens in the async body, including the reset: a synchronous
    // setState here would cascade a render before the effect has done anything.
    void (async () => {
      if (!currentDesignId) {
        if (!isCancelled()) setResolved({ forId: null, context: NONE });
        return;
      }
      const self = await loadDesign(toDesignId(currentDesignId));
      if (isCancelled()) return;
      if (!isOk(self) || !self.value.variantOf) {
        setResolved({ forId: currentDesignId, context: NONE });
        return;
      }

      const parent = await loadDesign(self.value.variantOf);
      if (isCancelled()) return;
      // A variant whose parent is gone keeps the params it has and stops
      // reporting as a variant: there is nothing left to inherit from, and
      // showing an inherit UI against a design that does not exist is worse
      // than showing none.
      if (!isOk(parent) || !parent.value.params) {
        setResolved({ forId: currentDesignId, context: NONE });
        return;
      }

      const overrides = self.value.overrides ?? {};
      const { orphans } = applyOverrides(parent.value.params, overrides);
      setResolved({
        forId: currentDesignId,
        context: {
          isVariant: true,
          parentId: self.value.variantOf,
          parentName: parent.value.name,
          parentParams: parent.value.params,
          overrides,
          orphans,
        },
      });
    })();

    return () => {
      abandon(controller);
    };
  }, [currentDesignId, generation, session]);

  return { ...resolved.context, isLoading: resolved.forId !== currentDesignId, reload };
}
