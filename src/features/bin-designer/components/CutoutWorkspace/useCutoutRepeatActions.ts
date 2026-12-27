/**
 * The repeat actions of the cutout workspace: bake a repeat into separate
 * shapes, merge shapes into a repeat, and start one with the shortcut.
 */

import { useCallback } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { remainingCutoutCapacity, useDesignerStore } from '@/features/bin-designer/store';
import { unitTag } from '@/features/bin-designer/utils/cutoutHierarchy';
import {
  MAX_LID_CUTOUTS,
  MAX_RAISED_SHAPES,
  type Cutout,
  type CutoutArrayConfig,
} from '@/features/bin-designer/types';
import { applyFlattenArray, applyFlattenGroupArray } from '../panel/CutoutsSection/cutoutHelpers';
import { applyRepeatMerge } from '../../hooks/useRepeatSuggestion';
import { detectRepeatPattern, type RepeatDetection } from '@/shared/utils/cutoutRepeatDetect';
import { arrayInstanceCount, canArray } from '@/shared/utils/cutoutArray';
import { clampedDefaultConfig } from '../panel/CutoutsSection/repeatPresets';
import { trackEvent } from '@/shared/analytics/posthog';
import { useToastStore } from '@/core/store/toast';
import { useTranslation } from '@/i18n';

interface CutoutRepeatActionsArgs {
  /** The shapes of the board on screen. */
  readonly cutouts: readonly Cutout[];
  readonly selection: ReadonlySet<string>;
  /** Groups the editor is inside, outermost first; `[]` at the top level. */
  readonly groupContext: readonly string[];
  readonly binWidth: number;
  readonly binDepth: number;
}

interface CutoutRepeatActions {
  readonly handleFlattenArray: (id: string) => void;
  readonly handleFlattenGroupArray: (id: string) => void;
  readonly handleMergeIntoRepeat: (detection: RepeatDetection) => void;
  readonly handleMakeRepeat: () => void;
}

export function useCutoutRepeatActions({
  cutouts,
  selection,
  groupContext,
  binWidth,
  binDepth,
}: CutoutRepeatActionsArgs): CutoutRepeatActions {
  const t = useTranslation();
  const addToast = useToastStore((s) => s.addToast);
  const {
    params,
    cutoutTarget,
    addCutout,
    updateCutout,
    startTransaction,
    commitTransaction,
    mergeCutoutsIntoArray,
  } = useDesignerStore(
    useShallow((s) => ({
      params: s.params,
      cutoutTarget: s.ui.cutoutTarget,
      addCutout: s.addCutout,
      updateCutout: s.updateCutout,
      startTransaction: s.startTransaction,
      commitTransaction: s.commitTransaction,
      mergeCutoutsIntoArray: s.mergeCutoutsIntoArray,
    }))
  );

  const reportFlatten = useCallback(
    (outcome: ReturnType<typeof applyFlattenArray>, config: CutoutArrayConfig | undefined) => {
      if (outcome === 'no-room') {
        addToast(
          cutoutTarget === 'raised'
            ? t('toast.raisedFlattenNoRoom', { max: MAX_RAISED_SHAPES })
            : t('toast.flattenNoRoom', { max: MAX_LID_CUTOUTS }),
          'error'
        );
        return;
      }
      // Tracked after the fact: a declined flatten is not a flatten, and the
      // repeat it would have baked is still on the design.
      if (outcome === 'flattened' && config) {
        trackEvent('cutout_repeat_flattened', {
          mode: config.mode,
          instances: arrayInstanceCount(config),
        });
      }
    },
    [cutoutTarget, addToast, t]
  );

  const handleFlattenGroupArray = useCallback(
    (id: string) => {
      const member = cutouts.find((c) => c.id === id);
      // Read the config off the same unit the flatten will act on. Matching on
      // `groupId` finds the first loose cutout with a repeat ANYWHERE once the
      // member is a container's loose child, whose groupId is null.
      const tag = member ? unitTag(member, groupContext) : null;
      const config =
        tag === null
          ? undefined
          : cutouts.find((c) => unitTag(c, groupContext) === tag && c.array !== undefined)?.array;
      const capacity = remainingCutoutCapacity(cutoutTarget, params);
      const outcome = applyFlattenGroupArray(
        id,
        cutouts,
        updateCutout,
        addCutout,
        capacity,
        { start: startTransaction, commit: commitTransaction },
        groupContext
      );
      reportFlatten(outcome, config);
    },
    [
      cutouts,
      groupContext,
      updateCutout,
      addCutout,
      cutoutTarget,
      params,
      reportFlatten,
      startTransaction,
      commitTransaction,
    ]
  );

  const handleFlattenArray = useCallback(
    (id: string) => {
      const master = cutouts.find((c) => c.id === id);
      const capacity = remainingCutoutCapacity(cutoutTarget, params);
      const outcome = applyFlattenArray(id, cutouts, updateCutout, addCutout, capacity, {
        start: startTransaction,
        commit: commitTransaction,
      });
      reportFlatten(outcome, master?.array);
    },
    [
      cutouts,
      updateCutout,
      addCutout,
      cutoutTarget,
      params,
      reportFlatten,
      startTransaction,
      commitTransaction,
    ]
  );

  const handleMergeIntoRepeat = useCallback(
    (detection: RepeatDetection) =>
      applyRepeatMerge(detection, { mergeCutoutsIntoArray, addToast, t }, 'context_menu'),
    [mergeCutoutsIntoArray, addToast, t]
  );

  // Ctrl+Shift+D. One cutout means "repeat this"; a detected pattern means
  // "these are already a repeat, make it one". Both readings of the same
  // intent, so the binding does not change meaning with the selection.
  const handleMakeRepeat = useCallback(() => {
    const selected = cutouts.filter((c) => selection.has(c.id));
    if (selected.length === 1) {
      const cutout = selected[0];
      if (!canArray(cutout) || cutout.array) return;
      const config = clampedDefaultConfig(cutout, binWidth, binDepth);
      if (!config) return;
      updateCutout(cutout.id, { array: config });
      trackEvent('cutout_repeat_created', {
        source: 'shortcut',
        mode: config.mode,
        instances: arrayInstanceCount(config),
      });
      return;
    }
    const detection = detectRepeatPattern(selected, binWidth, binDepth);
    if (detection) {
      applyRepeatMerge(detection, { mergeCutoutsIntoArray, addToast, t }, 'shortcut');
    }
  }, [cutouts, selection, binWidth, binDepth, updateCutout, mergeCutoutsIntoArray, addToast, t]);

  return { handleFlattenArray, handleFlattenGroupArray, handleMergeIntoRepeat, handleMakeRepeat };
}
