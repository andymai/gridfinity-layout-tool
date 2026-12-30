import { useCallback, useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useDesignerStore } from '@/features/bin-designer/store';
import { useSettingsStore } from '@/core/store';
import { useTranslation } from '@/i18n';
import type { LowFrontLabelPlates } from '@/features/bin-designer/types/lowFront';
import {
  lowFrontLabelLock,
  lowFrontLabelProblemText,
} from '@/features/bin-designer/utils/controlLocks';
import { getCompartmentReadingOrder } from '@/features/bin-designer/utils/compartments';
import { lowFrontLabelFallback, planLowFrontLabel } from '@/shared/utils/lowFrontLabelPlan';
import { lowFrontLabelMinHeightMm } from '@/shared/utils/lowFrontPlan';

export interface FrontLabelField {
  /** Compartment id, or null for the wide plate's own text. */
  readonly compartmentId: number | null;
  readonly displayNumber: number;
  readonly value: string;
  readonly overflows: boolean;
}

export function useFrontLabel() {
  const { params, setParams, setCompartmentText, labelTextOverflow } = useDesignerStore(
    useShallow((s) => ({
      params: s.params,
      setParams: s.setParams,
      setCompartmentText: s.setCompartmentText,
      labelTextOverflow: s.generation.mesh?.labelTextOverflow ?? null,
    }))
  );
  const t = useTranslation();
  const { lowFront } = params;
  const label = lowFront?.label;
  // The slot grows with the nozzle, so a narrow front can lose its plates to a wide one.
  const nozzleSizeMm = useSettingsStore((s) => s.settings.printSettings.nozzleSizeMm);
  const sized = useMemo(() => ({ ...params, nozzleSizeMm }), [params, nozzleSizeMm]);
  const plan = useMemo(() => planLowFrontLabel(sized), [sized]);
  const minHeightMm = lowFrontLabelMinHeightMm(params);

  const toggle = useCallback(() => {
    if (!lowFront) return;
    const { label: current, ...bare } = lowFront;
    setParams({
      lowFront: current
        ? bare
        : {
            ...bare,
            heightMm: Math.max(bare.heightMm, minHeightMm),
            label: { plates: 'wide' },
          },
    });
  }, [lowFront, minHeightMm, setParams]);

  const setPlates = useCallback(
    (plates: LowFrontLabelPlates) => {
      if (lowFront?.label && lowFront.label.plates !== plates) {
        setParams({ lowFront: { ...lowFront, label: { ...lowFront.label, plates } } });
      }
    },
    [lowFront, setParams]
  );

  const fallback = lowFrontLabelFallback(params);
  const commitWideText = useCallback(
    (raw: string) => {
      if (!lowFront?.label) return;
      const { text: current, ...bare } = lowFront.label;
      const text = raw.trim();
      if (text === (current ?? fallback)) return;
      // The same words as the compartment caption follow it again when it changes.
      setParams({
        lowFront: { ...lowFront, label: text === fallback ? bare : { ...bare, text } },
      });
    },
    [fallback, lowFront, setParams]
  );

  const fields = useMemo((): FrontLabelField[] => {
    if (!label || plan.plates.length === 0) return [];
    const overflowing = new Set(
      (labelTextOverflow ?? []).filter((o) => o.scope === 'lowFront').map((o) => o.index)
    );
    if (label.plates === 'wide') {
      return [
        {
          compartmentId: null,
          displayNumber: 1,
          value: label.text ?? fallback,
          overflows: overflowing.has(0),
        },
      ];
    }
    const order = getCompartmentReadingOrder(params.compartments);
    const ids = [...new Set(plan.plates.flatMap((p) => p.compartmentId ?? []))];
    return ids.map((id) => ({
      compartmentId: id,
      displayNumber: order.indexOf(id) + 1,
      value: params.compartments.compartmentTexts?.[id] ?? '',
      overflows: plan.plates.some((p, i) => p.compartmentId === id && overflowing.has(i)),
    }));
  }, [fallback, label, labelTextOverflow, params.compartments, plan]);

  // The label tabs section lists every plate of the design while its tabs hold plates.
  const listedWithTabs = params.label.enabled && params.label.mode === 'socket';

  return {
    state: {
      enabled: label !== undefined,
      plates: label?.plates ?? 'wide',
      fields,
      problem: label && plan.problem ? lowFrontLabelProblemText(plan.problem, t) : undefined,
      showPlateList: !listedWithTabs && plan.plates.length > 0,
    },
    meta: { locked: lowFrontLabelLock(sized, t), minHeightMm },
    handlers: { toggle, setPlates, commitWideText, commitCompartmentText: setCompartmentText },
    t,
  };
}
