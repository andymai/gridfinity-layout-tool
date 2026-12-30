/**
 * Interior compartment dimension lines for the 3D preview.
 *
 * Mirrors `BinDimensions` (the bin's exterior width/depth/height annotations)
 * but for interior compartments: the one hovered in the 2D grid editor or the
 * 3D preview, the one pinned by a click there, or every one while Show all
 * sizes is on. At rest nothing is shown, so dense grids never paint dozens of
 * overlapping lines unless asked.
 *
 * Lines sit at the top of the compartment's dividers (the opening plane) so
 * they read clearly from the default top-down-ish camera. Labels report the
 * usable cavity size (divider walls subtracted), and follow a divider moved
 * with Shift, matching the 2D readout.
 *
 * The bin mesh is centered at origin in XY; the cavity floor is at `floorZ`.
 * All coordinates are millimeters (scene unit = mm).
 */

import { Line } from '@react-three/drei';
import { useMemo } from 'react';
import { SceneText } from '@/shared/components/preview/SceneText';
import { useShallow } from 'zustand/react/shallow';
import { useDisplayedDesigner } from '@/features/bin-designer/store/displayedDesign';
import { binDimensions, cutoutInterior } from '@/shared/utils/binDimensions';
import {
  compartmentCavityExact,
  shownCompartmentIds,
} from '@/features/bin-designer/utils/compartmentDimensions';
import { dividedInterior, dividersRiseIntoLip } from '@/shared/utils/compartmentCavities';
import type { DividedInterior } from '@/shared/utils/compartmentCavities';
import type { CompartmentConfig } from '@/features/bin-designer/types';
import { calculateDividerHeight, resolveCompartmentDividerHeight } from '@/shared/utils/slotMath';
import { usePreviewColors } from '@/shared/components/preview/usePreviewColors';
import { useMeasureUnit } from '@/shared/hooks/useMeasureUnit';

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

interface DimensionFrame {
  readonly compartments: CompartmentConfig;
  readonly interior: DividedInterior;
  readonly wallHeight: number;
  readonly floorZ: number;
  readonly stackingLip: boolean;
  readonly riseIntoLip: boolean;
  /** A size in mm as the label reads it, in the user's unit. */
  readonly label: (mm: number) => string;
}

/** The lines and labels for one compartment's cavity, or null when it has none to show. */
function dimensionGeometry(frame: DimensionFrame, id: number) {
  const {
    compartments,
    interior,
    wallHeight,
    floorZ,
    stackingLip,
    riseIntoLip,
    label: formatMm,
  } = frame;
  const cavity = compartmentCavityExact(compartments, id, interior);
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
  const autoHeight = calculateDividerHeight({ height: 'auto' }, wallHeight, stackingLip);
  const dividerH = resolveCompartmentDividerHeight(
    compartments.dividerHeight,
    autoHeight,
    riseIntoLip
  );
  const topZ = floorZ + dividerH;
  // Seen from above, the height line is a point at the corner. The label
  // takes the row behind the width label, right of the depth label's
  // column; a narrow cavity has no room there, so it sits in front of
  // the opening, clear of both labels inside. It lies in the plane of the
  // other two: lower down, it slides onto the width label as the camera
  // tips toward the front.
  const heightLabelPos: Vec3 = narrow
    ? [cx, yFront - LABEL_GAP, topZ]
    : [xLeft + LABEL_GAP + FONT_SIZE, yFront + LABEL_GAP + LINE_STEP, topZ];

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
}

type DimensionGeometry = NonNullable<ReturnType<typeof dimensionGeometry>>;

export function CompartmentDimensions() {
  const {
    params,
    showAllCompartmentSizes,
    pinnedCompartmentId,
    pinnedCompartmentCells,
    hoveredCompartmentId,
  } = useDisplayedDesigner(
    useShallow((s) => ({
      params: s.params,
      showAllCompartmentSizes: s.ui.showAllCompartmentSizes,
      pinnedCompartmentId: s.ui.pinnedCompartmentId,
      pinnedCompartmentCells: s.ui.pinnedCompartmentCells,
      hoveredCompartmentId: s.ui.hoveredCompartmentId,
    }))
  );
  const colors = usePreviewColors();
  const { readoutValue, symbol } = useMeasureUnit();

  const { wallHeight, floorZ } = binDimensions(params);
  // The grid lies over the interior as the generator builds it: an overhang
  // widens it, and a pull tab wall narrows it and moves its centre.
  const { offsetX, offsetY } = cutoutInterior(params);
  const interior = useMemo(() => dividedInterior(params), [params]);
  const { compartments, base } = params;
  const riseIntoLip = dividersRiseIntoLip(params, interior);
  const ids = shownCompartmentIds(
    { showAllCompartmentSizes, pinnedCompartmentId, pinnedCompartmentCells, hoveredCompartmentId },
    compartments
  );
  const key = ids.join(',');

  const geometries = useMemo(() => {
    if (interior.innerW <= 0 || interior.innerD <= 0) return [];
    const frame = {
      compartments,
      interior,
      wallHeight,
      floorZ,
      stackingLip: base.stackingLip,
      riseIntoLip,
      label: (mm: number) => `${readoutValue(mm)} ${symbol}`,
    };
    return key === ''
      ? []
      : key.split(',').flatMap((id) => {
          const geometry = dimensionGeometry(frame, Number(id));
          return geometry ? [{ id: Number(id), geometry }] : [];
        });
  }, [
    key,
    compartments,
    interior,
    wallHeight,
    floorZ,
    base.stackingLip,
    riseIntoLip,
    readoutValue,
    symbol,
  ]);

  if (geometries.length === 0) return null;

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
    <group position={[offsetX, offsetY, 0]}>
      {geometries.map(({ id, geometry }) => (
        <DimensionSet
          key={id}
          geometry={geometry}
          // Every compartment shares one divider height, and side by side the
          // height labels would run into the compartment in front.
          withHeight={!showAllCompartmentSizes}
          lineProps={lineProps}
          textProps={textProps}
        />
      ))}
    </group>
  );
}

function DimensionSet({
  geometry,
  withHeight,
  lineProps,
  textProps,
}: {
  readonly geometry: DimensionGeometry;
  readonly withHeight: boolean;
  readonly lineProps: Omit<React.ComponentProps<typeof Line>, 'points'>;
  readonly textProps: Omit<React.ComponentProps<typeof SceneText>, 'children'>;
}) {
  return (
    <group>
      <Line points={geometry.width.line} {...lineProps} />
      <Line points={geometry.width.capLeft} {...lineProps} />
      <Line points={geometry.width.capRight} {...lineProps} />
      <SceneText
        position={geometry.width.labelPos}
        anchorX="center"
        anchorY="middle"
        {...textProps}
      >
        {geometry.width.label}
      </SceneText>

      <Line points={geometry.depth.line} {...lineProps} />
      <Line points={geometry.depth.capFront} {...lineProps} />
      <Line points={geometry.depth.capBack} {...lineProps} />
      <SceneText
        position={geometry.depth.labelPos}
        anchorX="center"
        anchorY="middle"
        rotation={[0, 0, Math.PI / 2]}
        {...textProps}
      >
        {geometry.depth.label}
      </SceneText>

      {withHeight && (
        <>
          <Line points={geometry.height.line} {...lineProps} />
          <Line points={geometry.height.capBottom} {...lineProps} />
          <Line points={geometry.height.capTop} {...lineProps} />
          <SceneText
            position={geometry.height.labelPos}
            anchorX={geometry.height.anchorX}
            anchorY="middle"
            {...textProps}
          >
            {geometry.height.label}
          </SceneText>
        </>
      )}
    </group>
  );
}
