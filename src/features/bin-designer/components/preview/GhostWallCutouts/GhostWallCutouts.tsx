/**
 * Renders ghost wall cutout outlines in the 3D preview during mesh regeneration.
 *
 * Shows translucent blue rectangle outlines at each wall cutout position.
 * Provides immediate visual feedback when wall cutout parameters change.
 *
 * Pattern matches GhostSlotLines.tsx (LineSegments2 with LineMaterial).
 */

import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { useDisplayedDesigner } from '@/features/bin-designer/store/displayedDesign';
import { useGhostLineSegments } from '../useGhostLineSegments';
import { GRIDFINITY } from '@/features/bin-designer/constants/gridfinity';
import { GRIDFINITY_SPEC, baseWallHeight } from '@/shared/printSettings/gridfinityGeometry';
import { CUT_RIM_CLEARANCE } from '@/shared/generation/generatorConstants';
import {
  computeCutoutCenter,
  cornerSlackFor,
  cutoutSide,
  resolveCutoutCornerRadii,
  resolveCutoutDrop,
  resolveCutoutSpan,
  safeCutoutCornerRadii,
  shoulderBlend,
  type SafeCornerRadii,
} from '@/shared/utils/wallCutoutPosition';
import { useSceneHighlight } from '@/features/bin-designer/hooks/useSceneHighlight';

const GHOST_OPACITY = 0.75;
const LINE_WIDTH = 2;

export function GhostWallCutouts() {
  const ghostColor = useSceneHighlight('lip');
  const {
    width,
    depth,
    height,
    gridUnitMm,
    gridUnitMmY,
    heightUnitMm,
    wallThickness,
    walls,
    base,
    extraWallHeightMm,
    generationStatus,
  } = useDisplayedDesigner(
    useShallow((s) => ({
      width: s.params.width,
      depth: s.params.depth,
      height: s.params.height,
      gridUnitMm: s.params.gridUnitMm,
      gridUnitMmY: s.params.gridUnitMmY,
      heightUnitMm: s.params.heightUnitMm,
      wallThickness: s.params.wallThickness,
      walls: s.params.walls,
      base: s.params.base,
      extraWallHeightMm: s.params.extraWallHeightMm,
      generationStatus: s.generation.status,
    }))
  );

  const outerW = width * gridUnitMm - GRIDFINITY.TOLERANCE;
  const outerD = depth * (gridUnitMmY ?? gridUnitMm) - GRIDFINITY.TOLERANCE;
  const innerW = outerW - 2 * wallThickness;
  const innerD = outerD - 2 * wallThickness;
  const totalH = height * heightUnitMm;
  const wallHeight = baseWallHeight(base, totalH);
  const rawCollar = extraWallHeightMm ?? 0;
  const collarMm = Number.isFinite(rawCollar) ? Math.max(0, rawCollar) : 0;

  const shouldShow = walls.enabled && generationStatus === 'generating';

  const geometry = useMemo(() => {
    if (!shouldShow) return null;

    const positions: number[] = [];

    const ARC_SEGMENTS = 16;

    // Helper: push a line segment in the correct axis orientation
    const pushLine = (
      axis: 'front-back' | 'left-right',
      cx: number,
      cy: number,
      localX0: number,
      localZ0: number,
      localX1: number,
      localZ1: number
    ) => {
      if (axis === 'front-back') {
        positions.push(cx + localX0, cy, localZ0, cx + localX1, cy, localZ1);
      } else {
        positions.push(cy, cx + localX0, localZ0, cy, cx + localX1, localZ1);
      }
    };

    /**
     * A corner arc, tessellated anticlockwise from `startAngle` around `centre`.
     *
     * On a straight side both radii the panel exposes are quarter arcs against
     * the same pair of axes: the top round-over blends the rim into the cut's
     * side, the bottom fillet blends the side into the floor. Only the quadrant
     * differs. A funnel's leaning side shortens the top one's `sweep`.
     */
    const addQuarter = (
      axis: 'front-back' | 'left-right',
      cx: number,
      cy: number,
      centreX: number,
      centreZ: number,
      startAngle: number,
      radius: number,
      sweep = Math.PI / 2
    ) => {
      if (radius <= 0) return;
      for (let i = 0; i < ARC_SEGMENTS; i++) {
        const a0 = startAngle + sweep * (i / ARC_SEGMENTS);
        const a1 = startAngle + sweep * ((i + 1) / ARC_SEGMENTS);
        pushLine(
          axis,
          cx,
          cy,
          centreX + Math.cos(a0) * radius,
          centreZ + Math.sin(a0) * radius,
          centreX + Math.cos(a1) * radius,
          centreZ + Math.sin(a1) * radius
        );
      }
    };

    /**
     * The two shoulder blends, drawn on every shape.
     *
     * The cut flares outward as it rises and reaches its full radius exactly
     * at the rim, so the outline has to open there too — otherwise dragging
     * the radius moves nothing on screen until the worker returns.
     */
    const addTopFlares = (
      axis: 'front-back' | 'left-right',
      cx: number,
      cy: number,
      hw: number,
      rimZ: number,
      corner: SafeCornerRadii
    ) => {
      // Each blend is centred a radius outboard of the cut and a radius below
      // the rim, so it lands tangent to the rim above and to the cut's own
      // side below. `addQuarter` sweeps anticlockwise, which puts the right
      // blend in the quadrant from +z round to -x and the left one from +x
      // round to +z — the two are NOT the same start angle mirrored.
      addQuarter(
        axis,
        cx,
        cy,
        hw + corner.topRight,
        rimZ - corner.topRight,
        Math.PI / 2,
        corner.topRight
      );
      addQuarter(axis, cx, cy, -hw - corner.topLeft, rimZ - corner.topLeft, 0, corner.topLeft);
    };

    // U-notch outline: bottom + two sides, open at top
    const addUNotch = (
      cx: number,
      cy: number,
      z0: number,
      rimZ: number,
      hw: number,
      axis: 'front-back' | 'left-right',
      corner: SafeCornerRadii
    ) => {
      pushLine(axis, cx, cy, -hw + corner.bottomLeft, z0, hw - corner.bottomRight, z0); // Bottom
      pushLine(axis, cx, cy, hw, z0 + corner.bottomRight, hw, rimZ - corner.topRight); // Right side
      pushLine(axis, cx, cy, -hw, z0 + corner.bottomLeft, -hw, rimZ - corner.topLeft); // Left side
      // Bottom fillets sweep from the floor (pointing -z) round to the side.
      addQuarter(
        axis,
        cx,
        cy,
        hw - corner.bottomRight,
        z0 + corner.bottomRight,
        -Math.PI / 2,
        corner.bottomRight
      );
      addQuarter(
        axis,
        cx,
        cy,
        -hw + corner.bottomLeft,
        z0 + corner.bottomLeft,
        Math.PI,
        corner.bottomLeft
      );
      addTopFlares(axis, cx, cy, hw, rimZ, corner);
    };

    // Scoop outline: semicircle arc + two sides to top
    const addScoop = (
      cx: number,
      cy: number,
      z0: number,
      rimZ: number,
      wallTopZ: number,
      hw: number,
      axis: 'front-back' | 'left-right',
      corner: SafeCornerRadii
    ) => {
      addTopFlares(axis, cx, cy, hw, rimZ, corner);
      // The chord sits on the wall top, dropped by the deeper of the two
      // round-overs below a collarless rim, and each end runs straight down to
      // it from wherever its own round-over lands — the same pen the profile
      // draws.
      const topZ = Math.min(wallTopZ, rimZ - collarMm - Math.max(corner.topLeft, corner.topRight));
      for (const [x, r] of [
        [hw, corner.topRight],
        [-hw, corner.topLeft],
      ] as const) {
        if (topZ < rimZ - r - 1e-6) pushLine(axis, cx, cy, x, rimZ - r, x, topZ);
      }
      const sagitta = Math.min(hw, topZ - z0); // Clamp arc depth to floor boundary
      // Circular segment: compute radius from chord (2*hw) and sagitta
      const chord = 2 * hw;
      const r = sagitta / 2 + (chord * chord) / (8 * sagitta);
      const arcTopZ = topZ; // Where the arc starts (top of cutout)
      // Draw arc from right to left (angles relative to circle center)
      const circleCenterZ = arcTopZ - sagitta + r;
      for (let i = 0; i < ARC_SEGMENTS; i++) {
        // Angle from right edge to left edge
        const halfAngle = Math.asin(hw / r);
        const a0 = -Math.PI / 2 - halfAngle + (2 * halfAngle * i) / ARC_SEGMENTS;
        const a1 = -Math.PI / 2 - halfAngle + (2 * halfAngle * (i + 1)) / ARC_SEGMENTS;
        pushLine(
          axis,
          cx,
          cy,
          Math.cos(a0) * r,
          circleCenterZ + Math.sin(a0) * r,
          Math.cos(a1) * r,
          circleCenterZ + Math.sin(a1) * r
        );
      }
    };

    // Funnel outline: tapered sides + bottom, open at top
    const addFunnel = (
      cx: number,
      cy: number,
      z0: number,
      rimZ: number,
      hw: number,
      axis: 'front-back' | 'left-right',
      corner: SafeCornerRadii
    ) => {
      // The profile's taper starts above the rim, where the cutter overshoots
      // it, so it is shallower than one drawn from the rim and meets the rim
      // inside the nominal span.
      const side = cutoutSide('funnel', 2 * hw, rimZ - z0, CUT_RIM_CLEARANCE);
      const bottomHW = side.bottomHalfWidth;
      const right = shoulderBlend(side.halfWidthAtRim, rimZ, side.lean, corner.topRight);
      const left = shoulderBlend(side.halfWidthAtRim, rimZ, side.lean, corner.topLeft);
      pushLine(axis, cx, cy, -bottomHW, z0, bottomHW, z0); // Bottom
      pushLine(axis, cx, cy, right.side[0], right.side[1], bottomHW, z0); // Right taper
      pushLine(axis, cx, cy, -left.side[0], left.side[1], -bottomHW, z0); // Left taper
      // No bottom fillet here: the taper meets the floor at an oblique angle,
      // and an outline that is wrong by a visible amount is worse than one
      // that is plainly approximate. The solid still fillets it.
      addQuarter(
        axis,
        cx,
        cy,
        right.centre[0],
        right.centre[1],
        Math.PI / 2,
        right.radius,
        right.sweep
      );
      addQuarter(
        axis,
        cx,
        cy,
        -left.centre[0],
        left.centre[1],
        Math.PI / 2 - left.sweep,
        left.radius,
        left.sweep
      );
    };

    const addOutline = (
      cx: number,
      cy: number,
      z0: number,
      rimZ: number,
      wallTopZ: number,
      hw: number,
      axis: 'front-back' | 'left-right',
      corner: SafeCornerRadii
    ) => {
      switch (walls.shape) {
        case 'scoop':
          return addScoop(cx, cy, z0, rimZ, wallTopZ, hw, axis, corner);
        case 'funnel':
          return addFunnel(cx, cy, z0, rimZ, hw, axis, corner);
        default:
          return addUNotch(cx, cy, z0, rimZ, hw, axis, corner);
      }
    };

    const sides: Array<{
      key: 'front' | 'back' | 'left' | 'right';
      wallSpan: number;
      cx: number;
      cy: number;
      axis: 'front-back' | 'left-right';
    }> = [
      { key: 'front', wallSpan: innerW, cx: 0, cy: -innerD / 2, axis: 'front-back' },
      { key: 'back', wallSpan: innerW, cx: 0, cy: innerD / 2, axis: 'front-back' },
      { key: 'left', wallSpan: innerD, cx: 0, cy: -innerW / 2, axis: 'left-right' },
      { key: 'right', wallSpan: innerD, cx: 0, cy: innerW / 2, axis: 'left-right' },
    ];

    // The cut runs up through the collar as well as the lip.
    const lipRoom = collarMm + (base.stackingLip ? GRIDFINITY_SPEC.LIP_HEIGHT : 0);
    for (const side of sides) {
      const sideConfig = walls[side.key];
      if (!sideConfig.enabled) continue;
      const cutW = resolveCutoutSpan(sideConfig, side.wallSpan);
      const userCutH = resolveCutoutDrop(sideConfig, wallHeight);
      if (cutW < 0.1 || userCutH < 0.1) continue;

      const centerOffset = computeCutoutCenter(
        side.wallSpan,
        cutW,
        wallThickness,
        sideConfig.alignment,
        sideConfig.offset
      );

      // Ghost Z is in final mesh coordinates (translated up by SOCKET_HEIGHT).
      // The outline stops at the rim, the highest material the cut passes
      // through, and leaves out the overshoot above it.
      const wallTopZ = totalH;
      const rimZ = wallTopZ + lipRoom;

      // Same clamps the profile applies, so the outline cannot promise a blend
      // the solid will decline to build.
      const corner = safeCutoutCornerRadii(
        resolveCutoutCornerRadii(walls, sideConfig, cutW),
        cutW,
        userCutH,
        lipRoom,
        cornerSlackFor(side.wallSpan, cutW, centerOffset)
      );

      addOutline(
        side.cx + centerOffset,
        side.cy,
        wallTopZ - userCutH,
        rimZ,
        wallTopZ,
        cutW / 2,
        side.axis,
        corner
      );
    }

    if (positions.length === 0) return null;

    const geo = new LineSegmentsGeometry();
    geo.setPositions(positions);
    return geo;
    // `base.stackingLip` and not `base`: the lip is the only field the outline
    // reads directly, and `wallHeight` already covers the rest. Toggling it
    // changes no other dependency, so leaving it out strands the outline on
    // the previous clamp.
  }, [
    shouldShow,
    walls,
    innerW,
    innerD,
    wallHeight,
    wallThickness,
    totalH,
    base.stackingLip,
    collarMm,
  ]);

  const lineSegments = useGhostLineSegments(geometry, {
    color: ghostColor,
    opacity: GHOST_OPACITY,
    lineWidth: LINE_WIDTH,
  });

  if (!lineSegments) return null;

  return <primitive object={lineSegments} position={[0, 0, 0.1]} renderOrder={2} />;
}
