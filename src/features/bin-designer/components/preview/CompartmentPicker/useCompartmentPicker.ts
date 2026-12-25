import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useDisplayedDesigner } from '@/features/bin-designer/store/displayedDesign';
import type { BinParams } from '@/features/bin-designer/types';
import { binDimensions, cutoutInterior } from '@/shared/utils/binDimensions';
import { dividedInterior, dividersRiseIntoLip } from '@/shared/utils/compartmentCavities';
import { compartmentAt, livePin } from '@/features/bin-designer/utils/compartmentDimensions';
import { getCompartmentCount } from '@/features/bin-designer/utils/compartments';
import { calculateDividerHeight, resolveCompartmentDividerHeight } from '@/shared/utils/slotMath';

/** A pointer that travels further than this between press and release was orbiting the view. */
const CLICK_SLOP_PX = 4;

interface OpeningsPlane {
  readonly width: number;
  readonly depth: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** A point on the opening plane, in the cavity frame, and how far the pointer travelled to get there. */
export interface PickerPoint {
  readonly x: number;
  readonly y: number;
  readonly delta?: number;
}

/** Lies over the openings, level with the divider tops. Null when the bin has one compartment. */
export function openingsPlane(params: BinParams): OpeningsPlane | null {
  const { wallHeight, floorZ } = binDimensions(params);
  const { innerW, innerD, offsetX, offsetY } = cutoutInterior(params);
  const { compartments, base } = params;
  if (getCompartmentCount(compartments) <= 1 || innerW <= 0 || innerD <= 0) return null;
  const dividers = resolveCompartmentDividerHeight(
    compartments.dividerHeight,
    calculateDividerHeight({ height: 'auto' }, wallHeight, base.stackingLip),
    dividersRiseIntoLip(params, dividedInterior(params))
  );
  return { width: innerW, depth: innerD, x: offsetX, y: offsetY, z: floorZ + dividers };
}

/**
 * Hover and pin for the compartment sizes in the 3D preview. Esc lets a pin go.
 */
export function useCompartmentPicker() {
  const { params, pinnedId, setHovered, setPinned } = useDisplayedDesigner(
    useShallow((s) => ({
      params: s.params,
      pinnedId: livePin(s.ui, s.params.compartments),
      setHovered: s.setHoveredCompartmentId,
      setPinned: s.setPinnedCompartmentId,
    }))
  );
  const interior = useMemo(() => dividedInterior(params), [params]);
  const plane = useMemo(() => openingsPlane(params), [params]);
  const { compartments } = params;
  // The store hears a change of compartment, not every pointer move.
  const hovered = useRef<number | null>(null);

  const hover = useCallback(
    (id: number | null) => {
      if (hovered.current === id) return;
      hovered.current = id;
      setHovered(id);
    },
    [setHovered]
  );

  useEffect(() => {
    if (pinnedId === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPinned(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pinnedId, setPinned]);

  // A picker that goes away, as a tool turns on, leaves no hover behind.
  useEffect(() => () => hover(null), [hover]);

  const at = (p: PickerPoint) => compartmentAt(compartments, interior, p.x, p.y);

  return {
    plane,
    move: (p: PickerPoint) => hover(at(p)),
    leave: () => hover(null),
    click: (p: PickerPoint) => {
      if ((p.delta ?? 0) > CLICK_SLOP_PX) return;
      const id = at(p);
      setPinned(id === null || id === pinnedId ? null : id);
    },
  };
}
