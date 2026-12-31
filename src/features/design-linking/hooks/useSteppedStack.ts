import { useCallback, useEffect, useMemo, useState } from 'react';
import { isOk } from '@/core/result';
import { useLayoutStore, useSelectionStore, useToastStore } from '@/core/store';
import type { Bin, DesignId } from '@/core/types';
import { loadDesign } from '@/features/bin-designer';
import type { BinParams } from '@/features/bin-designer';
import { useTranslation } from '@/i18n';
import { captureException } from '@/shared/analytics/posthog/eventsErrors';
import { useMutations } from '@/shared/contexts';
import { planSteppedStack } from '../domain/steppedStack';
import type { SteppedStackPlan } from '../domain/steppedStack';
import { buildSteppedStack, stackParams } from './buildSteppedStack';

export interface UseSteppedStack {
  /** Null while the design loads, and when it did not load. */
  readonly params: BinParams | null;
  /** Null with no params, and for a bin that takes no stack. */
  readonly plan: SteppedStackPlan | null;
  readonly isLoading: boolean;
  /** False when nothing was built, so the caller can stay open. */
  readonly build: (count: number) => Promise<boolean>;
}

export function useSteppedStack(bin: Bin): UseSteppedStack {
  const t = useTranslation();
  const layout = useLayoutStore((s) => s.layout);
  const addToast = useToastStore((s) => s.addToast);
  const { addBin, addLayer, deleteLayer } = useMutations();
  const { linkedDesignId } = bin;
  const [loaded, setLoaded] = useState<{
    readonly id: DesignId;
    readonly params: BinParams | null;
  } | null>(null);

  useEffect(() => {
    if (linkedDesignId === undefined) return;
    let isCurrent = true;
    void loadDesign(linkedDesignId).then((result) => {
      if (!isCurrent) return;
      const params = isOk(result) ? result.value.params : undefined;
      setLoaded({
        id: linkedDesignId,
        params: params ? stackParams({ id: linkedDesignId, params }) : null,
      });
    });
    return () => {
      isCurrent = false;
    };
  }, [linkedDesignId]);

  const isLoading = loaded === null || loaded.id !== linkedDesignId;
  const params = isLoading ? null : loaded.params;
  const plan = useMemo(
    () => (params === null ? null : planSteppedStack(bin, params, layout)),
    [bin, params, layout]
  );

  const build = useCallback(
    async (count: number): Promise<boolean> => {
      const placed = await buildSteppedStack({
        binId: bin.id,
        count,
        nameOf: (design, tier) => t('designLinking.steppedStack.designName', { design, tier }),
        addBin,
        addLayer,
        deleteLayer,
      }).catch((error: unknown) => {
        captureException(error instanceof Error ? error : new Error(String(error)), {
          source: 'stepped_stack',
        });
        return null;
      });
      const top = placed?.at(-1);
      const on = useLayoutStore.getState().layout.bins.find((b) => b.id === top)?.layerId;
      if (top !== undefined && on !== undefined) {
        // The grid shows the active layer and the ones below it, so the top one shows every step.
        useSelectionStore.getState().setActiveLayer(on);
        useSelectionStore.getState().setSelectedBins([top]);
      }
      addToast(
        placed === null
          ? { message: t('designLinking.steppedStack.toast.failed'), type: 'error', duration: 6000 }
          : {
              message: t('designLinking.steppedStack.toast.built', { count: placed.length + 1 }),
              type: 'success',
              duration: 4000,
            }
      );
      return placed !== null;
    },
    [addBin, addLayer, deleteLayer, addToast, bin.id, t]
  );

  return { params, plan, isLoading, build };
}
