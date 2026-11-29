/**
 * Proposed pockets over the board, in the theme's amber: added pockets and
 * moved pockets' destinations as dashed outlines over a faint fill, the way a
 * moved pocket travels, and removed pockets faded into the board, dashed and
 * struck through. Drawn over the shapes and under the handles; it takes no
 * pointer events, so the board works as usual underneath.
 *
 * Lines are drei's Line, a set number of pixels wide at any zoom: WebGL's own
 * lines are one pixel, too thin to read in amber on a light bin colour.
 */

import { useEffect, useMemo, useState } from 'react';
import * as THREE from 'three';
import { Line } from '@react-three/drei';
import type { CutoutTarget } from '@/features/bin-designer/types';
import { useSettingsStore } from '@/core/store/settings';
import { usePrefersReducedMotion } from '@/shared/hooks/usePrefersReducedMotion';
import { RENDER_ORDER } from './constants';
import type { GhostMarks, GhostPoint, GhostSegment, GhostShape } from './ghostPocketMarks';
import { useGhostFade } from './useGhostFade';

/** The amber the theme gives warnings, if the token cannot be read. */
const FALLBACK_AMBER = '#f59e0b';
const Z = 0.08;
const FILL_OPACITY = 0.2;
/** How far a removed pocket fades into the board. */
const SCRIM_OPACITY = 0.55;
const LINE_OPACITY = 1;
const LINE_PX = 1.5;
const STRIKE_PX = 2;
/** Arrowhead at the end of a moved pocket's way, in mm. */
const HEAD_MM = 2.5;
const HEAD_TURN = (28 * Math.PI) / 180;

function readAmber(): string {
  if (typeof document === 'undefined') return FALLBACK_AMBER;
  const value = getComputedStyle(document.documentElement).getPropertyValue('--color-warning');
  return value.trim() || FALLBACK_AMBER;
}

/** `--color-warning`, read again whenever the theme or contrast on the page changes. */
function useAmber(): string {
  const [amber, setAmber] = useState(readAmber);
  useEffect(() => {
    const observer = new MutationObserver(() => setAmber(readAmber()));
    observer.observe(document.documentElement, { attributes: true });
    return () => observer.disconnect();
  }, []);
  return amber;
}

type Points = [number, number, number][];

const closedRing = (ring: readonly GhostPoint[]): Points =>
  [...ring, ring[0]].map((p) => [p.x, p.y, Z]);

const segment = ({ from, to }: GhostSegment): Points => [
  [from.x, from.y, Z],
  [to.x, to.y, Z],
];

/** The two barbs at the end of a way, as one open line through its tip. */
function arrowhead({ from, to }: GhostSegment): Points {
  const angle = Math.atan2(from.y - to.y, from.x - to.x);
  const length = Math.min(HEAD_MM, Math.hypot(to.x - from.x, to.y - from.y) / 3);
  const barb = (turn: number): [number, number, number] => [
    to.x + length * Math.cos(angle + turn),
    to.y + length * Math.sin(angle + turn),
    Z,
  ];
  return [barb(HEAD_TURN), [to.x, to.y, Z], barb(-HEAD_TURN)];
}

function areaOf(shape: GhostShape): THREE.ShapeGeometry {
  const [rim, ...islands] = shape;
  const area = new THREE.Shape(rim.map((p) => new THREE.Vector2(p.x, p.y)));
  area.holes = islands.map((ring) => new THREE.Path(ring.map((p) => new THREE.Vector2(p.x, p.y))));
  return new THREE.ShapeGeometry(area);
}

interface GhostPockets3DProps {
  readonly marks: GhostMarks | null;
  /** The board on screen, whose switch drops what was shown at once. */
  readonly board: CutoutTarget;
  /** The board's colour, which a removed pocket fades toward. */
  readonly boardColour: string;
}

export function GhostPockets3D({ marks, board, boardColour }: GhostPockets3DProps) {
  const prefersReducedMotion = usePrefersReducedMotion();
  const reduceMotionSetting = useSettingsStore((s) => s.settings.reduceMotion);
  const { shown, opacity } = useGhostFade(
    marks,
    prefersReducedMotion || reduceMotionSetting,
    board
  );
  const amber = useAmber();

  const drawn = useMemo(() => {
    if (!shown) return null;
    return {
      fills: shown.arriving.map(areaOf),
      scrims: shown.leaving.map(areaOf),
      outlines: [...shown.arriving, ...shown.leaving].flatMap((shape) => shape.map(closedRing)),
      strikes: shown.strikes.map(segment),
      ways: shown.moves.map(segment),
      heads: shown.moves.map(arrowhead),
    };
  }, [shown]);
  useEffect(
    () => () => {
      for (const geometry of [...(drawn?.fills ?? []), ...(drawn?.scrims ?? [])]) {
        geometry.dispose();
      }
    },
    [drawn]
  );

  if (!drawn) return null;
  const line = {
    color: amber,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    renderOrder: RENDER_ORDER.GHOST_POCKET_LINES,
  };
  const area = (geometry: THREE.ShapeGeometry, colour: string, alpha: number, key: string) => (
    <mesh key={key} geometry={geometry} position-z={Z} renderOrder={RENDER_ORDER.GHOST_POCKET_FILL}>
      <meshBasicMaterial
        color={colour}
        transparent
        opacity={alpha * opacity}
        depthTest={false}
        depthWrite={false}
        side={THREE.DoubleSide}
      />
    </mesh>
  );

  // The group's own order places the whole overlay over the pockets' groups;
  // each nested group sorts its children from its own order, not the scene's.
  return (
    <group renderOrder={RENDER_ORDER.GHOST_POCKET_FILL}>
      {drawn.scrims.map((g, i) => area(g, boardColour, SCRIM_OPACITY, `scrim-${i}`))}
      {drawn.fills.map((g, i) => area(g, amber, FILL_OPACITY, `fill-${i}`))}
      {drawn.outlines.map((points, i) => (
        <Line
          key={`outline-${i}`}
          {...line}
          points={points}
          lineWidth={LINE_PX}
          dashed
          dashSize={1.5}
          gapSize={1}
          opacity={LINE_OPACITY * opacity}
        />
      ))}
      {drawn.ways.map((points, i) => (
        <Line
          key={`way-${i}`}
          {...line}
          points={points}
          lineWidth={LINE_PX}
          dashed
          dashSize={0.8}
          gapSize={0.8}
          opacity={LINE_OPACITY * opacity}
        />
      ))}
      {[...drawn.heads, ...drawn.strikes].map((points, i) => (
        <Line
          key={`stroke-${i}`}
          {...line}
          points={points}
          lineWidth={STRIKE_PX}
          opacity={LINE_OPACITY * opacity}
        />
      ))}
    </group>
  );
}
