import { useEffect, useMemo, useRef } from 'react';
import type { RefObject } from 'react';
import type { Object3D } from 'three';
import { useShallow } from 'zustand/react/shallow';
import type { CutPlaneEquation } from '@/shared/components/preview/cutView/cutPlacement';
import {
  useDisplayedDesigner,
  useGetDisplayed,
} from '@/features/bin-designer/store/displayedDesign';
import { boundOf } from '@/shared/components/preview/parts/clippedSurface';
import { isLoosePart } from '@/features/bin-designer/utils/looseParts';
import { partsOfSettings } from '@/features/bin-designer/utils/partActions';
import type { BinPart } from '@/features/bin-designer/utils/partRegions';
import {
  isCompartmentKey,
  isNamedByGrid,
  isSameGrid,
  isSamePlan,
} from '@/features/bin-designer/utils/partRegions';
import type { ScreenRect } from '@/shared/components/preview/parts/placeBeside';
import { CompartmentPicker } from '../CompartmentPicker';
import { PREVIEW_Z_OFFSET } from '../LidMesh/lidAnchorZ';
import { LooseHighlight } from './LooseHighlight';
import { PartHighlight } from './PartHighlight';
import { usePartPointer } from './usePartPointer';
import type { PickableBin } from './usePickableBin';
import { usePickableBin } from './usePickableBin';

const named = (bin: PickableBin | null, key: string | null): readonly BinPart[] =>
  bin?.parts.filter((part) => part.key === key) ?? [];

const isLoose = ({ kind }: BinPart): boolean => isLoosePart(kind);

export interface PartPickerProps {
  readonly modelRef: RefObject<Object3D | null>;
  /** The bin shows as the pieces that it prints in. */
  readonly inPieces: boolean;
  readonly highlight: string;
  /** The plane that cuts the model on screen, so picks land on what shows. */
  readonly cut: CutPlaneEquation | null;
  /** How far the label plates are out of their sockets. */
  readonly plateSlideMm: number;
  /** The cube is in its corner, and clicks there are its own. */
  readonly viewCube: boolean;
  /** Where the pointer is over a part, in px of the window. */
  readonly onPoint: (x: number, y: number) => void;
  /** Where a click landed on a bin whose parts can't be selected, in px of the window. */
  readonly onUnpickable: (x: number, y: number) => void;
  /** Where the selected part is, in px of the canvas. */
  readonly onPlace: (place: ScreenRect) => void;
}

/** Names the part of the bin under the pointer, and selects it on a click. */
export function PartPicker({
  modelRef,
  inPieces,
  highlight,
  cut,
  plateSlideMm,
  viewCube,
  onPoint,
  onUnpickable,
  onPlace,
}: PartPickerProps) {
  const bin = usePickableBin(inPieces);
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
  const { cellId, pointed } = useDisplayedDesigner(
    useShallow((s) => ({ cellId: s.ui.hoveredCompartmentId, pointed: s.ui.pointedSettings }))
  );
  usePartPointer({ bin, modelRef, cut, viewCube, onPoint, onUnpickable });

  const hovered = bin?.parts.find(({ key }) => key === hoveredKey);
  const selectedParts = useMemo(() => named(bin, selectedKey), [bin, selectedKey]);
  const selected = selectedParts.at(0);

  // The sizes of a compartment show for the one under the pointer and the selected one.
  const hoveredId = hovered?.kind === 'compartment' ? hovered.id : null;
  const selectedId = selected?.kind === 'compartment' ? selected.id : null;
  useEffect(() => {
    setCompartment(hoveredId);
    return () => setCompartment(null);
  }, [hoveredId, setCompartment]);
  // On another grid the same number or place is another compartment or divider.
  const last = useRef({ cols, cells, selectedKey });
  useEffect(() => {
    const before = last.current;
    last.current = { cols, cells, selectedKey };
    if (isSameGrid(before, last.current)) return;
    const { ui } = getDisplayed();
    if (ui.hoveredPartKey !== null && isNamedByGrid(ui.hoveredPartKey)) setHovered(null);
    // One that was selected along with its grid means a part of the new one.
    const isOld = selectedKey === before.selectedKey;
    if (!isOld || selectedKey === null || !isNamedByGrid(selectedKey)) return;
    if (isCompartmentKey(selectedKey) && isSamePlan(before, last.current)) return;
    setSelected(null);
  }, [cols, cells, selectedKey, getDisplayed, setHovered, setSelected]);
  // A pin holds for one list of cells only, so a new list needs a new one.
  useEffect(() => {
    setPinned(selectedId);
    return () => setPinned(null);
  }, [selectedId, cells, setPinned]);

  useEffect(() => () => setHovered(null), [setHovered]);

  const kept = useMemo(() => cut && boundOf(cut, PREVIEW_Z_OFFSET), [cut]);

  const lit = useMemo(() => {
    if (!bin) return [];
    if (hovered) return [hovered];
    const own = partsOfSettings(pointed, bin.parts, bin.params, cellId);
    if (isSameGrid(bin.params.compartments, { cols, cells })) return own;
    // Until the bin is built again, its compartments are not the ones in the panel.
    return own.filter(({ key, kind }) => kind !== 'inside' && !isNamedByGrid(key));
  }, [bin, hovered, cellId, pointed, cols, cells]);
  const others = useMemo(
    () => lit.filter((part) => part.key !== selectedKey && !isLoose(part)),
    [lit, selectedKey]
  );
  const looseOthers = useMemo(
    () => lit.filter((part) => part.key !== selectedKey && isLoose(part)),
    [lit, selectedKey]
  );

  // Without a list of parts, the openings still show their sizes.
  if (!bin || bin.parts.length === 0) return inPieces ? null : <CompartmentPicker />;
  const shared = { bin, color: highlight, cut: kept, plateSlideMm };
  const loose = { modelRef, color: highlight, cut };
  const chosen = { parts: selectedParts, selected: true, onPlace };
  const lights = { selected: false, strong: !hovered };
  return (
    <>
      <group position={[0, 0, PREVIEW_Z_OFFSET]}>
        {selected && !isLoose(selected) && <PartHighlight {...shared} {...chosen} />}
        {others.length > 0 && <PartHighlight {...shared} {...lights} parts={others} />}
      </group>
      {selected && isLoose(selected) && <LooseHighlight {...loose} {...chosen} />}
      {looseOthers.length > 0 && <LooseHighlight {...loose} {...lights} parts={looseOthers} />}
    </>
  );
}
