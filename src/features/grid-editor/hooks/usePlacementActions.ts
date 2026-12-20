import { useCallback, useMemo } from 'react';
import { batch } from '@/core/cqrs';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { STAGING_ID } from '@/core/constants';
import { isOk } from '@/core/result';
import type { DomainError } from '@/core/result';
import {
  useHalfGridModeStore,
  useInteractionStore,
  useLayoutStore,
  useSelectionStore,
  useToastStore,
} from '@/core/store';
import type { PlacementGhost } from '@/core/store/interaction';
import type { BinId } from '@/core/types';
import { useTranslation } from '@/i18n';
import { captureException } from '@/shared/analytics/posthog/eventsErrors';
import { useMutations } from '@/shared/contexts';
import { getCollabMode } from '@/shared/hooks/useCollabMode';
import { useDesignerRouting } from '@/shared/hooks/useDesignerRouting';
import { binLabelFor } from '@/shared/utils/binLabel';
import { checkGhost, nextFreeGhost, nudgeGhost, turnGhost } from '../utils/placement';

const NAME_IN_ACTION = 24;

function shortName(name: string): string {
  return name.length > NAME_IN_ACTION ? `${name.slice(0, NAME_IN_ACTION - 1)}…` : name;
}

/** The ghost passed `checkGhost`, so a refusal here is one that the ghost could not show. */
function reportRefusedDrop(error: DomainError): null {
  captureException(new Error(`Placement drop refused: ${error.code}`), {
    source: 'placement_drop_refused',
    ...('reason' in error && typeof error.reason === 'string' ? { reason: error.reason } : {}),
  });
  return null;
}

export interface PlacementActions {
  readonly move: (ghost: PlacementGhost) => void;
  readonly nudge: (dx: number, dy: number) => void;
  readonly turn: () => void;
  /**
   * Drops a bin where the ghost stands. With `next`, the ghost moves on to the
   * next free spot, for keys and touch, where no pointer moves it.
   */
  readonly drop: (at?: PlacementGhost, after?: 'stay' | 'next') => boolean;
  readonly link: (binId: BinId) => boolean;
  readonly finish: () => void;
}

export function usePlacementActions(): PlacementActions {
  const t = useTranslation();
  const { addBin, updateBin } = useMutations();
  const { navigateToDesign } = useDesignerRouting();

  const move = useCallback((ghost: PlacementGhost) => {
    const { placement, setPlacementGhost } = useInteractionStore.getState();
    if (placement === null) return;
    const now = placement.ghost;
    if (
      now.x === ghost.x &&
      now.y === ghost.y &&
      now.width === ghost.width &&
      now.depth === ghost.depth &&
      now.halfTurned === ghost.halfTurned
    ) {
      return;
    }
    setPlacementGhost(ghost);
  }, []);

  const nudge = useCallback(
    (dx: number, dy: number) => {
      const { placement } = useInteractionStore.getState();
      if (placement === null) return;
      move(nudgeGhost(placement.ghost, dx, dy, useLayoutStore.getState().layout.drawer));
    },
    [move]
  );

  const turn = useCallback(() => {
    const { placement } = useInteractionStore.getState();
    if (placement === null) return;
    move(turnGhost(placement, useLayoutStore.getState().layout.drawer));
  }, [move]);

  const drop = useCallback(
    (at?: PlacementGhost, after: 'stay' | 'next' = 'stay'): boolean => {
      const { placement, setPlacementGhost, recordPlacementDrop, announceToScreenReader } =
        useInteractionStore.getState();
      if (placement === null) return false;
      const ghost = at ?? placement.ghost;
      const { layout } = useLayoutStore.getState();
      const { activeLayerId, activeCategoryId, setSelectedBins } = useSelectionStore.getState();
      if (!checkGhost({ ...placement, ghost }, layout, activeLayerId).valid) {
        setPlacementGhost(ghost);
        return false;
      }

      const { request } = placement;
      const footprint = {
        x: ghost.x,
        y: ghost.y,
        width: ghost.width,
        depth: ghost.depth,
        layerId: activeLayerId,
      };
      const waiting = layout.bins.find(
        (bin) => bin.id === request.stashedBinId && bin.layerId === STAGING_ID
      );
      const placedId = batch((): BinId | null => {
        if (waiting !== undefined) {
          const moved = updateBin(waiting.id, {
            ...footprint,
            halfTurned: ghost.halfTurned === true,
          });
          return isOk(moved) ? waiting.id : reportRefusedDrop(moved.error);
        }
        const added = addBin({
          ...footprint,
          ...(ghost.halfTurned === true ? { halfTurned: true } : {}),
          height: request.height,
          category: activeCategoryId,
          label: binLabelFor(request.name),
          notes: '',
          ...(request.designId === undefined ? {} : { linkedDesignId: request.designId }),
        });
        return isOk(added) ? added.value : reportRefusedDrop(added.error);
      });
      if (placedId === null) return false;

      setSelectedBins([placedId]);
      const step = useHalfGridModeStore.getState().halfGridMode ? 0.5 : 1;
      const next =
        after === 'next'
          ? nextFreeGhost(
              { ...placement, ghost },
              useLayoutStore.getState().layout,
              activeLayerId,
              step
            )
          : null;
      recordPlacementDrop(placedId, next ?? ghost);
      announceToScreenReader(
        t('grid.placement.placedAnnounce', {
          name: request.name || t('binDesigner.placeInLayout.defaultName'),
        })
      );
      return true;
    },
    [addBin, updateBin, t]
  );

  const finish = useCallback(() => {
    const { placement, endPlacement } = useInteractionStore.getState();
    if (placement === null) return;
    endPlacement();
    const { request } = placement;
    const name = request.name || t('binDesigner.placeInLayout.defaultName');
    const { bins } = useLayoutStore.getState().layout;
    const onGrid = new Set(
      placement.placedIds.filter((id) =>
        bins.some((bin) => bin.id === id && bin.layerId !== STAGING_ID)
      )
    ).size;
    const { addToast } = useToastStore.getState();
    if (onGrid === 0) {
      const stillWaiting = bins.some(
        (bin) => bin.id === request.stashedBinId && bin.layerId === STAGING_ID
      );
      if (stillWaiting) {
        addToast({
          message: t('binDesigner.placeInLayout.staged', { name }),
          type: 'info',
          duration: 4000,
        });
      }
      return;
    }
    const { designId } = request;
    if (request.source !== 'designer' || designId === undefined) return;
    addToast({
      message:
        onGrid === 1
          ? t('grid.placement.placedAnnounce', { name })
          : t('grid.placement.finished', { name, count: onGrid }),
      type: 'success',
      duration: 8000,
      action: {
        label: t('grid.placement.backToDesign', { name: shortName(name) }),
        onClick: () => navigateToDesign(designId),
      },
    });
  }, [navigateToDesign, t]);

  const link = useCallback(
    (binId: BinId): boolean => {
      const { placement, endPlacement } = useInteractionStore.getState();
      const designId = placement?.request.designId;
      if (placement === null || designId === undefined) return false;
      const linked = batch(() => updateBin(binId, { linkedDesignId: designId }));
      if (!isOk(linked)) return false;
      endPlacement();
      useSelectionStore.getState().setSelectedBins([binId]);
      const step = useHistoryStore.getState().past.at(-1)?.layout;
      // Other people edit a shared layout too, so its Undo stays with the keys.
      const undo =
        step === undefined || getCollabMode().isCollaborative
          ? {}
          : {
              action: {
                label: t('common.undo'),
                onClick: () => {
                  const history = useHistoryStore.getState();
                  if (history.past.at(-1)?.layout === step) history.undo();
                },
              },
            };
      useToastStore.getState().addToast({
        message: t('designLinking.toast.linked', {
          name: placement.request.name || t('binDesigner.placeInLayout.defaultName'),
        }),
        type: 'success',
        duration: 6000,
        ...undo,
      });
      return true;
    },
    [updateBin, t]
  );

  return useMemo(
    () => ({ move, nudge, turn, drop, link, finish }),
    [move, nudge, turn, drop, link, finish]
  );
}
