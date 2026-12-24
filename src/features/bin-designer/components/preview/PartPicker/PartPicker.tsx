import { useEffect, useMemo, useRef } from 'react';
import type { RefObject } from 'react';
import type { Object3D } from 'three';
import { useShallow } from 'zustand/react/shallow';
import type { CutPlaneEquation } from '@/shared/components/preview/cutView/cutPlacement';
import {
  useDisplayedDesigner,
  useGetDisplayed,
} from '@/features/bin-designer/store/displayedDesign';
import type { Bound } from '@/features/bin-designer/utils/partGround';
import { isNamedByGrid } from '@/features/bin-designer/utils/partRegions';
import type { ScreenRect } from '@/features/bin-designer/utils/placeBeside';
import { CompartmentPicker } from '../CompartmentPicker';
import { PREVIEW_Z_OFFSET } from '../LidMesh/lidAnchorZ';
import { PartHighlight } from './PartHighlight';
import { usePartPointer } from './usePartPointer';
import { usePickableBin } from './usePickableBin';

export interface PartPickerProps {
  readonly modelRef: RefObject<Object3D | null>;
  readonly highlight: string;
  /** The plane that cuts the model on screen, so picks land on what shows. */
  readonly cut: CutPlaneEquation | null;
  /** How far the label plates are out of their sockets. */
  readonly plateSlideMm: number;
  /** The cube is in its corner, and clicks there are its own. */
  readonly viewCube: boolean;
  /** Where the pointer is over a part, in px of the window. */
  readonly onPoint: (x: number, y: number) => void;
  /** Where the selected part is, in px of the canvas. */
  readonly onPlace: (place: ScreenRect) => void;
}

/** Names the part of the bin under the pointer, and selects it on a click. */
export function PartPicker({
  modelRef,
  highlight,
  cut,
  plateSlideMm,
  viewCube,
  onPoint,
  onPlace,
}: PartPickerProps) {
  const bin = usePickableBin();
  const getDisplayed = useGetDisplayed();
  const {
    hoveredKey,
    selectedKey,
    cols,
    cells,
    setHovered,
    setSelected,
    setCompartment,
    setPinned,
  } = useDisplayedDesigner(
    useShallow((s) => ({
      hoveredKey: s.ui.hoveredPartKey,
      selectedKey: s.ui.selectedPartKey,
      cols: s.params.compartments.cols,
      cells: s.params.compartments.cells,
      setHovered: s.setHoveredPartKey,
      setSelected: s.setSelectedPartKey,
      setCompartment: s.setHoveredCompartmentId,
      setPinned: s.setPinnedCompartmentId,
    }))
  );
  usePartPointer({ bin, modelRef, cut, viewCube, onPoint });

  const hovered = bin?.parts.find(({ key }) => key === hoveredKey);
  const selected = bin?.parts.find(({ key }) => key === selectedKey);

  // The sizes of a compartment show for the one under the pointer and the selected one.
  const hoveredId = hovered?.kind === 'compartment' ? hovered.id : null;
  const selectedId = selected?.kind === 'compartment' ? selected.id : null;
  useEffect(() => {
    setCompartment(hoveredId);
    return () => setCompartment(null);
  }, [hoveredId, setCompartment]);
  // On another grid the same number or place is another compartment or divider.
  const grid = useRef({ cols, cells });
  useEffect(() => {
    const before = grid.current;
    grid.current = { cols, cells };
    if (before.cols === cols && before.cells.join() === cells.join()) return;
    const { ui } = getDisplayed();
    if (ui.hoveredPartKey !== null && isNamedByGrid(ui.hoveredPartKey)) setHovered(null);
    if (ui.selectedPartKey !== null && isNamedByGrid(ui.selectedPartKey)) setSelected(null);
  }, [cols, cells, getDisplayed, setHovered, setSelected]);
  // A pin holds for one list of cells only, so a new list needs a new one.
  useEffect(() => {
    setPinned(selectedId);
    return () => setPinned(null);
  }, [selectedId, cells, setPinned]);

  // A picker that goes away, as a tool turns on, leaves nothing lit behind it.
  useEffect(
    () => () => {
      setHovered(null);
      setSelected(null);
    },
    [setHovered, setSelected]
  );

  const kept = useMemo<Bound | null>(() => {
    if (!cut) return null;
    const { normal, constant } = cut;
    return [normal.x, normal.y, normal.z, constant + normal.z * PREVIEW_Z_OFFSET];
  }, [cut]);

  // Without a list of parts, the openings still show their sizes.
  if (!bin || bin.parts.length === 0) return <CompartmentPicker />;
  const shared = { bin, color: highlight, cut: kept, plateSlideMm };
  return (
    <group position={[0, 0, PREVIEW_Z_OFFSET]}>
      {selected && <PartHighlight {...shared} part={selected} selected onPlace={onPlace} />}
      {hovered && hovered !== selected && (
        <PartHighlight {...shared} part={hovered} selected={false} />
      )}
    </group>
  );
}
