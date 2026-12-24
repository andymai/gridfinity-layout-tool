/**
 * WebGL drawing preview for corner-to-corner shape creation.
 *
 * Dashed outline showing the shape being drawn.
 * World coordinates: mm, Y-up.
 */

import { useMemo } from 'react';
import * as THREE from 'three';
import type { Cutout, CutoutShape } from '@/features/bin-designer/types';
import { DEFAULT_KNIFE_SPEC, DEFAULT_POLYGON_SIDES } from '@/features/bin-designer/types';
import { regularPolygonPoints, slotCornerRadius } from '@/shared/utils/cutoutPolygon';
import { trapezoidOutline } from '@/shared/utils/cutoutTrapezoid';
import { RENDER_ORDER } from './constants';
import { useHighlight } from './highlight';
import { knifeSlotOverlayLoops } from './knifeSlotOverlayGeometry';

interface DrawingPreview3DProps {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly depth: number;
  readonly shape: CutoutShape;
  /** Wall-aligned angle for a knife slot flicked into orientation (deg). */
  readonly rotation?: number;
}

/** Build a closed outline as 2D points; the caller lifts to 3D and builds the fill shape. */
function buildOutlinePoints2D(
  x: number,
  y: number,
  width: number,
  depth: number,
  shape: CutoutShape
): THREE.Vector2[] {
  const cx = x + width / 2;
  const cy = y + depth / 2;

  if (shape === 'circle') {
    const segments = 64;
    const rx = width / 2;
    const ry = depth / 2;
    return Array.from({ length: segments + 1 }, (_, i) => {
      const theta = (i / segments) * Math.PI * 2;
      return new THREE.Vector2(cx + rx * Math.cos(theta), cy + ry * Math.sin(theta));
    });
  }

  if (shape === 'polygon') {
    const poly = regularPolygonPoints(DEFAULT_POLYGON_SIDES, width, depth);
    const pts = poly.map((p) => new THREE.Vector2(cx + p.x, cy + p.y));
    if (poly.length > 0) pts.push(new THREE.Vector2(cx + poly[0].x, cy + poly[0].y));
    return pts;
  }

  if (shape === 'trapezoid') {
    // A new trapezoid takes the default taper and no corner radius.
    const ring = trapezoidOutline({ width, depth, cornerRadius: 0 }) ?? [];
    const pts = ring.map((p) => new THREE.Vector2(cx + p.x, cy + p.y));
    if (ring.length > 0) pts.push(new THREE.Vector2(cx + ring[0].x, cy + ring[0].y));
    return pts;
  }

  if (shape === 'slot' || shape === 'knifeSlot') {
    const r = slotCornerRadius(width, depth);
    const quad = 12;
    const pts: THREE.Vector2[] = [];
    const corners: [number, number, number][] = [
      [x + r, y + r, Math.PI],
      [x + width - r, y + r, -Math.PI / 2],
      [x + width - r, y + depth - r, 0],
      [x + r, y + depth - r, Math.PI / 2],
    ];
    for (const [acx, acy, start] of corners) {
      for (let i = 0; i <= quad; i++) {
        const a = start + (Math.PI / 2) * (i / quad);
        pts.push(new THREE.Vector2(acx + r * Math.cos(a), acy + r * Math.sin(a)));
      }
    }
    if (pts.length > 0) pts.push(pts[0].clone());
    return pts;
  }

  return [
    new THREE.Vector2(x, y),
    new THREE.Vector2(x + width, y),
    new THREE.Vector2(x + width, y + depth),
    new THREE.Vector2(x, y + depth),
    new THREE.Vector2(x, y),
  ];
}

export function DrawingPreview3D({
  x,
  y,
  width,
  depth,
  shape,
  rotation = 0,
}: DrawingPreview3DProps) {
  const { accent } = useHighlight();
  const { lineObj, fillGeometry } = useMemo(() => {
    let pts2D = buildOutlinePoints2D(x, y, width, depth, shape);

    // A knife slot flicked into orientation carries a wall-aligned angle; spin
    // the outline about its centre by the same sign CutoutShapeMesh will use so
    // the dashed preview matches the placed slot exactly.
    if (rotation !== 0) {
      const theta = -(rotation * Math.PI) / 180;
      const cos = Math.cos(theta);
      const sin = Math.sin(theta);
      const cx = x + width / 2;
      const cy = y + depth / 2;
      pts2D = pts2D.map((p) => {
        const dx = p.x - cx;
        const dy = p.y - cy;
        return new THREE.Vector2(cx + dx * cos - dy * sin, cy + dx * sin + dy * cos);
      });
    }

    const pts3D = pts2D.map((p) => new THREE.Vector3(p.x, p.y, 0.04));
    const lineGeometry = new THREE.BufferGeometry().setFromPoints(pts3D);
    const lineMaterial = new THREE.LineDashedMaterial({
      color: accent,
      dashSize: 2,
      gapSize: 1,
      transparent: true,
      opacity: 0.9,
      depthTest: false,
    });
    const line = new THREE.Line(lineGeometry, lineMaterial);
    line.computeLineDistances();
    line.renderOrder = RENDER_ORDER.DRAWING_PREVIEW;

    // buildOutlinePoints2D closes every outline by repeating the first point;
    // THREE.Shape closes implicitly, so drop the duplicate before building the fill.
    const fillPts = pts2D[pts2D.length - 1].equals(pts2D[0]) ? pts2D.slice(0, -1) : pts2D;
    const fill = new THREE.ShapeGeometry(new THREE.Shape(fillPts));

    return { lineObj: line, fillGeometry: fill };
  }, [x, y, width, depth, shape, rotation, accent]);

  // While aiming a knife slot, draw the handle it will let past the wall so the
  // flick shows a whole knife, not just a capsule. openEnd is 'end' at creation,
  // so the rotation the drag stamped is the whole of the orientation.
  const handleObj = useMemo(() => {
    if (shape !== 'knifeSlot') return null;
    const synthetic = {
      shape,
      x,
      y,
      width,
      depth,
      rotation,
      groupId: null,
      knife: DEFAULT_KNIFE_SPEC,
    } as Cutout;
    const loops = knifeSlotOverlayLoops(synthetic);
    if (loops.length === 0) return null;
    const pts = loops[0].map(([px, py]) => new THREE.Vector3(px, py, 0.04));
    pts.push(pts[0].clone());
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = new THREE.LineBasicMaterial({
      color: accent,
      transparent: true,
      opacity: 0.9,
      depthTest: false,
    });
    const obj = new THREE.Line(geo, mat);
    obj.renderOrder = RENDER_ORDER.DRAWING_PREVIEW;
    return obj;
  }, [shape, x, y, width, depth, rotation, accent]);

  return (
    <group renderOrder={RENDER_ORDER.DRAWING_PREVIEW}>
      <mesh geometry={fillGeometry} position={[0, 0, 0.03]}>
        <meshBasicMaterial
          color={accent}
          transparent
          opacity={0.15}
          depthTest={false}
          side={THREE.DoubleSide}
        />
      </mesh>
      <primitive object={lineObj} />
      {handleObj && <primitive object={handleObj} />}
    </group>
  );
}
