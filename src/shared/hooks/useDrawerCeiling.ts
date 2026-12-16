/**
 * Drawer-ceiling fit for the whole layout.
 *
 * Joins the layout (bins, layers, height unit, baseplate) to the user's
 * measured drawer height, and resolves each linked bin's rise from the
 * custom-bin registry — the only synchronous view of a saved design.
 *
 * Returns null when the drawer is unmeasured, which is the signal for the
 * surfaces to prompt for a measurement instead of showing a fit answer.
 */

import { isRebuiltInLayout, linkedRiseMm, linkedTrayNestMm } from '@/shared/utils/linkedRise';
import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useLayoutStore } from '@/core/store/layout';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { useCustomBins } from '@/features/bin-designer';
import type { CustomBinRef } from '@/features/bin-designer';
import type { Bin, Layout } from '@/core/types';
import { LIP_PROTRUSION_MM } from '@/shared/utils/heightUnits';
import {
  drawerCeilingFit,
  type DrawerCeilingFit,
  type LinkedDesignRise,
} from '@/shared/utils/drawerCeiling';

type CeilingLayout = Pick<
  Layout,
  'bins' | 'layers' | 'heightUnitMm' | 'baseplateParams' | 'lowProfileBase' | 'drawer'
>;

/** The layout's fit under its measured drawer height, for code outside React; null when unmeasured. */
export function layoutCeilingFit(
  layout: CeilingLayout,
  customBins: readonly CustomBinRef[]
): DrawerCeilingFit | null {
  return ceilingFit(
    {
      bins: layout.bins,
      layers: layout.layers,
      heightUnitMm: layout.heightUnitMm,
      storedPlate: layout.baseplateParams ?? DEFAULT_BASEPLATE_PARAMS,
      lowProfileBase: layout.lowProfileBase === true,
      ceilingMm: layout.drawer.measuredMm?.height,
    },
    customBins
  );
}

interface CeilingFacts {
  readonly bins: readonly Bin[];
  readonly layers: Layout['layers'];
  readonly heightUnitMm: number;
  readonly storedPlate: NonNullable<Layout['baseplateParams']>;
  readonly lowProfileBase: boolean;
  readonly ceilingMm: number | undefined;
}

function ceilingFit(
  { bins, layers, heightUnitMm, storedPlate, lowProfileBase, ceilingMm }: CeilingFacts,
  customBins: readonly CustomBinRef[]
): DrawerCeilingFit | null {
  const byId = new Map(customBins.map((ref) => [ref.id, ref]));
  const linkedRise = (bin: Bin): LinkedDesignRise | undefined => {
    if (bin.linkedDesignId === undefined) return undefined;
    const ref = byId.get(bin.linkedDesignId);
    if (ref === undefined) return undefined;
    const isBin = isRebuiltInLayout(ref);
    const riseMm = linkedRiseMm(ref, { heightUnitMm, lowProfileBase });
    // A registry entry saved before `assembledRiseMm` existed, or an imported
    // mesh that has no params to derive one from, measures as a plain bin,
    // still on the stock foot when it is not a parametric bin.
    if (riseMm === undefined) {
      if (!lowProfileBase || isBin) return undefined;
      const hasLip = ref.hasLip ?? true;
      return {
        riseMm: bin.height * heightUnitMm + (hasLip ? LIP_PROTRUSION_MM : 0),
        socketless: ref.socketless ?? false,
        hasLip,
        standardFoot: true,
      };
    }
    return {
      riseMm,
      socketless: ref.socketless ?? false,
      trayNestMm: linkedTrayNestMm(ref, heightUnitMm),
      hasLip: ref.hasLip,
      hasLid: ref.seatedLid !== undefined,
      standardFoot: !isBin,
    };
  };

  const plate = lowProfileBase ? { ...storedPlate, lowProfileBase } : storedPlate;
  return drawerCeilingFit({ bins, layers, heightUnitMm, plate, ceilingMm, linkedRise });
}

export function useDrawerCeiling(): DrawerCeilingFit | null {
  const { bins, layers, heightUnitMm, storedPlate, lowProfileBase, ceilingMm } = useLayoutStore(
    useShallow((s) => ({
      bins: s.layout.bins,
      layers: s.layout.layers,
      heightUnitMm: s.layout.heightUnitMm,
      storedPlate: s.layout.baseplateParams ?? DEFAULT_BASEPLATE_PARAMS,
      lowProfileBase: s.layout.lowProfileBase === true,
      ceilingMm: s.layout.drawer.measuredMm?.height,
    }))
  );
  const customBins = useCustomBins();
  return useMemo(
    () =>
      ceilingFit(
        { bins, layers, heightUnitMm, storedPlate, lowProfileBase, ceilingMm },
        customBins
      ),
    [bins, layers, heightUnitMm, storedPlate, lowProfileBase, ceilingMm, customBins]
  );
}
