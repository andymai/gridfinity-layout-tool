import { useCallback, useMemo } from 'react';
import { trackViewToolUsed } from '@/shared/analytics/posthog/editorEvents';
import type { CutPlaneEquation } from '@/shared/components/preview/cutView/cutPlacement';
import type { Bound } from '@/shared/components/preview/parts/clippedSurface';
import { boundOf } from '@/shared/components/preview/parts/clippedSurface';
import { PartTint } from '@/shared/components/preview/parts/PartTint';
import type { ScreenRect } from '@/shared/components/preview/parts/placeBeside';
import type { Aim, Picks } from '@/shared/components/preview/parts/usePickPointer';
import { usePickPointer } from '@/shared/components/preview/parts/usePickPointer';
import type { ResolvedBaseplateParams } from '@/shared/types/bin';
import { usePlateParts } from '../../hooks/usePlateParts';
import { hoveredPart, selectedPart, useBaseplatePageStore } from '../../store/baseplatePageStore';
import { PLATE_LIFT_MM } from '../../utils/plateCut';
import type { PlateBody, PlatePartKey } from '../../utils/plateParts';
import { platePicker, plateShape } from '../../utils/plateParts';
import { showPlateSettings } from './plateActions';
import { usePlateBodies } from './usePlateBodies';

interface PartHighlightProps {
  readonly bodies: readonly PlateBody[];
  readonly parts: readonly PlatePartKey[];
  readonly cut: Bound | null;
  readonly color: string;
  readonly selected?: boolean;
  readonly strong?: boolean;
  readonly onPlace?: (place: ScreenRect) => void;
}

function PartHighlight({ bodies, parts, cut, selected = false, ...tint }: PartHighlightProps) {
  const { surface, edges } = useMemo(() => plateShape(bodies, parts, cut), [bodies, parts, cut]);
  if (surface.length === 0) return null;
  return (
    <PartTint
      {...tint}
      surface={surface}
      outline={selected ? edges : null}
      selected={selected}
      // A plate hides none of its parts, and all its pockets would show in its walls.
      seeThrough={false}
      liftMm={PLATE_LIFT_MM}
    />
  );
}

interface PlatePartPickerProps {
  readonly params: ResolvedBaseplateParams;
  /** The plane that cuts the plate on screen, so picks land on what shows. */
  readonly cut: CutPlaneEquation | null;
  readonly highlight: string;
  /** The cube is in its corner, and clicks there are its own. */
  readonly viewCube: boolean;
  /** Where the pointer is, in px of the window. */
  readonly onPoint: (x: number, y: number) => void;
  /** Where the selected part is, in px of the canvas. */
  readonly onPlace: (place: ScreenRect) => void;
}

export function PlatePartPicker({
  params,
  cut,
  highlight,
  viewCube,
  onPoint,
  onPlace,
}: PlatePartPickerProps) {
  const bodies = usePlateBodies(params);
  const parts = usePlateParts(params);
  const kept = useMemo(() => cut && boundOf(cut, PLATE_LIFT_MM), [cut]);

  const pick = useMemo(() => platePicker(bodies, params), [bodies, params]);
  const keyAt = useCallback(
    (e: PointerEvent, aim: Aim): string | null => {
      const { origin, direction } = aim(e.clientX, e.clientY);
      const { x, y, z } = origin;
      return pick({ origin: { x, y, z: z - PLATE_LIFT_MM }, direction }, kept);
    },
    [pick, kept]
  );
  const picks = useMemo<Picks>(() => {
    const store = useBaseplatePageStore.getState;
    const partOf = (key: string | null) => parts.find((part) => part.key === key);
    return {
      hover: (key) => {
        const next = partOf(key)?.key ?? null;
        if (next !== hoveredPart(store())) store().setHoveredPart(next);
      },
      selected: () => selectedPart(store()),
      select: (key) => {
        const part = partOf(key);
        store().setSelectedPart(part?.key ?? null);
        if (!part) return;
        trackViewToolUsed('baseplate', 'select_part');
        showPlateSettings(part, { focus: false, opensPanel: false });
      },
    };
  }, [parts]);
  usePickPointer({ keyAt, picks, viewCube, onPoint });

  const selected = useBaseplatePageStore(selectedPart);
  const hovered = useBaseplatePageStore(hoveredPart);
  const lit = useBaseplatePageStore((s) => s.litParts);
  const others = useMemo(
    () => (hovered ? [hovered] : lit).filter((key) => key !== selected),
    [hovered, lit, selected]
  );
  const picked = useMemo(() => (selected ? [selected] : []), [selected]);
  // The tint of a selected piece is on its part of the grid too, and two of them look darker.
  const around = useMemo(() => {
    const piece = parts.find(({ key, kind }) => kind === 'piece' && key === selected);
    if (!piece || !others.includes('grid')) return bodies;
    return bodies.filter(({ zones }) => zones.every(({ key }) => key !== piece.key));
  }, [bodies, others, parts, selected]);
  const shared = { bodies, cut: kept, color: highlight };
  return (
    <group position={[0, 0, PLATE_LIFT_MM]}>
      {selected && <PartHighlight {...shared} parts={picked} selected onPlace={onPlace} />}
      {others.length > 0 && (
        <PartHighlight {...shared} bodies={around} parts={others} strong={!hovered} />
      )}
    </group>
  );
}
