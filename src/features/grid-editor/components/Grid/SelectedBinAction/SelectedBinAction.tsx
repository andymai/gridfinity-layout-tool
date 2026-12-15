import type { ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { getCellSizeY } from '@/core/constants';
import { useInteractionStore, useLayoutStore, useSelectionStore } from '@/core/store';
import { effectiveGridUnitMmY } from '@/core/types';
import type { Bin } from '@/core/types';
import { useResponsive } from '@/shared/hooks';
import { useLinkedRiseKey } from '@/shared/hooks/useLinkedRiseKey';
import { isBinLocked } from '@/shared/utils/binLocation';
import { footprintContains } from '@/shared/utils/binShape';
import { binShapeOutline } from '@/shared/utils/binShapeOutline';
import { getRestingStack } from '@/shared/utils/restingStack';
import { useProposedBins } from '@/features/grid-editor/store/proposedBins';
import { INTERNAL_HANDLE_REACH, shouldUseExternalHandles } from '../../../utils/handlePositioning';
import { placed } from '../GhostBin';

const BUTTON_PX = 24;
// BinDesignButton's press area on a touch device reaches this far past its chip.
const TOUCH_REACH = 10;
const EDGE_INSET = 4;
const RESTING_CHIP_CLEARANCE = 20;
const ROOM_TO_GRAB = 8;
const PROBE_STEP = 8;
const PROBE_EDGE = 0.01;

interface PressArea {
  readonly top: number;
  readonly right: number;
  readonly size: number;
}

function shapeHolds(bin: Bin, width: number, height: number, area: PressArea): boolean {
  const left = width - area.right - area.size;
  const steps = Math.ceil(area.size / PROBE_STEP);
  const along = (i: number): number =>
    Math.min(Math.max((i / steps) * area.size, PROBE_EDGE), area.size - PROBE_EDGE);
  for (let i = 0; i <= steps; i++) {
    for (let j = 0; j <= steps; j++) {
      const x = bin.x + ((left + along(i)) / width) * bin.width;
      const y = bin.y + bin.depth - ((area.top + along(j)) / height) * bin.depth;
      if (!footprintContains(bin, x, y)) return false;
    }
  }
  return true;
}

interface SelectedBinActionProps {
  readonly cellSize: number;
  readonly gap: number;
  readonly render: (bin: Bin) => ReactNode;
}

export function SelectedBinAction({ cellSize, gap, render }: SelectedBinActionProps) {
  const { isTouchDevice } = useResponsive();
  const riseKey = useLinkedRiseKey();
  const { selectedId, activeLayerId } = useSelectionStore(
    useShallow((s) => ({
      selectedId: s.selectedBinIds.length === 1 ? s.selectedBinIds[0] : null,
      activeLayerId: s.activeLayerId,
    }))
  );
  const busy = useInteractionStore(
    (s) => s.interaction !== null || s.placement !== null || s.paintSize !== null
  );
  const hasProposal = useProposedBins((s) => s.proposal !== null);
  const { bin, drawer, restingZ, gridUnitMm, gridUnitMmY } = useLayoutStore(
    useShallow((s) => {
      const found = s.layout.bins.find((b) => b.id === selectedId);
      return {
        bin: found ?? null,
        drawer: s.layout.drawer,
        restingZ: found
          ? (getRestingStack(s.layout.bins, s.layout.layers, riseKey).bins.get(found.id)?.zStart ??
            0)
          : 0,
        gridUnitMm: s.layout.gridUnitMm,
        gridUnitMmY: effectiveGridUnitMmY(s.layout),
      };
    })
  );

  if (bin === null || bin.layerId !== activeLayerId || busy || hasProposal) return null;

  const shaped = binShapeOutline(bin) !== null;
  const reach = isTouchDevice ? TOUCH_REACH : 0;
  const edge = Math.max(EDGE_INSET, reach);
  const handlesInside =
    !isBinLocked(bin) && !shaped && !shouldUseExternalHandles(bin.width, bin.depth);
  const right = handlesInside ? INTERNAL_HANDLE_REACH + 2 : edge;
  const top = handlesInside
    ? INTERNAL_HANDLE_REACH + 2
    : restingZ > 0
      ? RESTING_CHIP_CLEARANCE
      : edge;

  const { layout, style } = placed(bin, {
    drawer,
    cellSize,
    cellSizeY: getCellSizeY(cellSize, gridUnitMm, gridUnitMmY),
    gap,
  });
  const needed = BUTTON_PX + ROOM_TO_GRAB;
  if (layout.binPixelWidth < right + needed || layout.binPixelHeight < top + needed) return null;
  // An empty cell of a shape can hold another bin, and that bin keeps its clicks.
  if (
    shaped &&
    !shapeHolds(bin, layout.binPixelWidth, layout.binPixelHeight, {
      top: top - reach,
      right: right - reach,
      size: BUTTON_PX + 2 * reach,
    })
  ) {
    return null;
  }

  return (
    <div
      data-selected-bin-action={bin.id}
      className="relative motion-safe:animate-fade-in"
      style={{ ...style, zIndex: 41 }}
    >
      <div className="absolute pointer-events-auto" style={{ top, right }}>
        {render(bin)}
      </div>
    </div>
  );
}
