/**
 * Interior compartment dimension lines for the 3D preview.
 *
 * Mirrors `BinDimensions` (the bin's exterior width/depth/height annotations)
 * but for a single interior compartment — the one currently hovered or
 * selected in the 2D grid editor (`ui.hoveredCompartmentId`). Drawing only the
 * active compartment keeps the preview uncluttered: at rest nothing is shown,
 * and dense grids never paint dozens of overlapping lines.
 *
 * Lines sit at the top of the compartment's dividers (the opening plane) so
 * they read clearly from the default top-down-ish camera. Labels report the
 * usable cavity size (divider walls subtracted), and follow a divider moved
 * with Shift, matching the 2D readout.
 *
 * The bin mesh is centered at origin in XY; the cavity floor is at `floorZ`.
 * All coordinates are millimeters (scene unit = mm).
 */

import { Line, Text } from '@react-three/drei';
import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useDisplayedDesigner } from '@/features/bin-designer/store/displayedDesign';
import { binDimensions } from '@/features/bin-designer/utils/binDimensions';
import {
  compartmentCavityExact,
  formatCompactMm,
} from '@/features/bin-designer/utils/compartmentDimensions';
import { getCompartmentCount } from '@/features/bin-designer/utils/compartments';
import { calculateDividerHeight, resolveCompartmentDividerHeight } from '@/shared/utils/slotMath';
import { useThreeColors } from '@/shared/hooks/useThemeEffect';

// Proportions scaled down from BinDimensions (compartments are smaller than
// the whole bin, so caps/labels need to be tighter to stay legible).
const END_CAP = 0.7;
const LABEL_GAP = 2.5;
const LINE_OPACITY = 0.65;
const TEXT_OPACITY = 0.85;
const FONT_SIZE = 3.5;
/** The height label sits one line behind the width label. */
const LINE_STEP = FONT_SIZE * 1.4;
/**
 * Narrower than this, a height label set right of the depth column would run
 * past the far wall into the next compartment, so it moves in front instead.
 */
const NARROW_CAVITY = 20;

type Vec3 = [number, number, number];

function formatMm(value: number): string {
  return `${formatCompactMm(value)}mm`;
}

export function CompartmentDimensions() {
  const { params, hoveredCompartmentId } = useDisplayedDesigner(
    useShallow((s) => ({
      params: s.params,
      hoveredCompartmentId: s.ui.hoveredCompartmentId,
    }))
  );
  const colors = useThreeColors();

  const { innerW, innerD, wallHeight, floorZ } = binDimensions(params);
  const { compartments, base } = params;

  const geometry = useMemo(() => {
    if (hoveredCompartmentId === null) return null;
    // A whole-bin compartment would just duplicate BinDimensions — skip it.
    if (getCompartmentCount(compartments) <= 1) return null;
    if (innerW <= 0 || innerD <= 0) return null;

    const cavity = compartmentCavityExact(compartments, hoveredCompartmentId, innerW, innerD);
    if (!cavity) return null;

    // Exact cavity extents (centered coords) from the generator model — edge
    // compartments are wider and offset from their cell, so use the true opening
    // rather than centering the cavity inside the pitch footprint.
    const { xMin: xLeft, xMax: xRight, yMin: yFront, yMax: yBack } = cavity;
    const cx = (xLeft + xRight) / 2;
    const narrow = cavity.width < NARROW_CAVITY;
    const cy = (yFront + yBack) / 2;

    // Height annotation tracks the resolved divider height (the wall that
    // actually separates this compartment), matching the readout's "H".
    const autoHeight = calculateDividerHeight({ height: 'auto' }, wallHeight, base.stackingLip);
    const dividerH = resolveCompartmentDividerHeight(compartments.dividerHeight, autoHeight);
    const topZ = floorZ + dividerH;
    const midZ = floorZ + dividerH / 2;
    // Seen from above, the height line is a point at the corner. The label
    // takes the row behind the width label, right of the depth label's
    // column; a narrow cavity has no room there, so it sits in front of
    // the opening, clear of both labels inside.
    const heightLabelPos: Vec3 = narrow
      ? [cx, yFront - LABEL_GAP, midZ]
      : [xLeft + LABEL_GAP + FONT_SIZE, yFront + LABEL_GAP + LINE_STEP, midZ];

    // All three measurement lines meet at the compartment's front-left-top
    // corner (the near corner from the default camera). Labels and end-caps sit
    // INSIDE the cavity so they read against the open compartment instead of
    // colliding with neighbouring compartments or the taller perimeter walls.
    return {
      width: {
        line: [
          [xLeft, yFront, topZ],
          [xRight, yFront, topZ],
        ] as [Vec3, Vec3],
        capLeft: [
          [xLeft, yFront, topZ],
          [xLeft, yFront + END_CAP, topZ],
        ] as [Vec3, Vec3],
        capRight: [
          [xRight, yFront, topZ],
          [xRight, yFront + END_CAP, topZ],
        ] as [Vec3, Vec3],
        labelPos: [cx, yFront + LABEL_GAP, topZ] as Vec3,
        label: formatMm(cavity.width),
      },
      depth: {
        line: [
          [xLeft, yFront, topZ],
          [xLeft, yBack, topZ],
        ] as [Vec3, Vec3],
        capFront: [
          [xLeft, yFront, topZ],
          [xLeft + END_CAP, yFront, topZ],
        ] as [Vec3, Vec3],
        capBack: [
          [xLeft, yBack, topZ],
          [xLeft + END_CAP, yBack, topZ],
        ] as [Vec3, Vec3],
        labelPos: [xLeft + LABEL_GAP, cy, topZ] as Vec3,
        label: formatMm(cavity.depth),
      },
      height: {
        line: [
          [xLeft, yFront, floorZ],
          [xLeft, yFront, topZ],
        ] as [Vec3, Vec3],
        capBottom: [
          [xLeft, yFront, floorZ],
          [xLeft + END_CAP, yFront, floorZ],
        ] as [Vec3, Vec3],
        capTop: [
          [xLeft, yFront, topZ],
          [xLeft + END_CAP, yFront, topZ],
        ] as [Vec3, Vec3],
        labelPos: heightLabelPos,
        anchorX: narrow ? ('center' as const) : ('left' as const),
        label: formatMm(dividerH),
      },
    };
  }, [hoveredCompartmentId, compartments, innerW, innerD, wallHeight, floorZ, base.stackingLip]);

  if (!geometry) return null;

  const lineProps = {
    color: colors.lineColor,
    lineWidth: 1,
    transparent: true,
    opacity: LINE_OPACITY,
  };
  const textProps = {
    fontSize: FONT_SIZE,
    color: colors.lineColor,
    fillOpacity: TEXT_OPACITY,
    outlineWidth: 0.3,
    outlineColor: colors.gradientBottom,
  };

  return (
    <group>
      <Line points={geometry.width.line} {...lineProps} />
      <Line points={geometry.width.capLeft} {...lineProps} />
      <Line points={geometry.width.capRight} {...lineProps} />
      <Text position={geometry.width.labelPos} anchorX="center" anchorY="middle" {...textProps}>
        {geometry.width.label}
      </Text>

      <Line points={geometry.depth.line} {...lineProps} />
      <Line points={geometry.depth.capFront} {...lineProps} />
      <Line points={geometry.depth.capBack} {...lineProps} />
      <Text
        position={geometry.depth.labelPos}
        anchorX="center"
        anchorY="middle"
        rotation={[0, 0, Math.PI / 2]}
        {...textProps}
      >
        {geometry.depth.label}
      </Text>

      <Line points={geometry.height.line} {...lineProps} />
      <Line points={geometry.height.capBottom} {...lineProps} />
      <Line points={geometry.height.capTop} {...lineProps} />
      <Text
        position={geometry.height.labelPos}
        anchorX={geometry.height.anchorX}
        anchorY="middle"
        {...textProps}
      >
        {geometry.height.label}
      </Text>
    </group>
  );
}
