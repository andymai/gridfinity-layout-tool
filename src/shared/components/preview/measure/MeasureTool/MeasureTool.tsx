/**
 * Point-to-point and wall-thickness measuring in the 3D preview (#3696).
 *
 * Picking does NOT go through the R3F event system, where a model only takes
 * part while something else needs its clicks. `measureModel` raycasts the parts
 * on screen instead. Everything drawn here is a drei `<Line>` or a troika
 * `<Text>`, both of which `exportPreviewGlb` filters out structurally.
 *
 * Two ways in, matching the 2D ruler's sticky/transient pair:
 *   - the toolbar toggle, where a click places a point and orbit stays live
 *     between clicks so the far point can be brought into view;
 *   - shift+drag on desktop, which suspends orbit for the length of the drag.
 *
 * A drag is told from a click by pointer travel, not by timing, so touch taps
 * place points and touch drags still orbit.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import { Line } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import type { Group, Object3D } from 'three';
import { Vector2, Vector3 } from 'three';
import { useTranslation } from '@/i18n';
import { useMeasureUnit } from '@/shared/hooks/useMeasureUnit';
import type { CutPlaneEquation } from '@/shared/components/preview/cutView/cutPlacement';
import { mmPerPixel } from '@/shared/components/preview/cutView/cutRig';
import { isDrag } from '@/shared/components/preview/pointerTravel';
import { SceneText } from '@/shared/components/preview/SceneText';
import { isOnViewCube } from '@/shared/components/preview/ViewCube';
import { isTextEntryTarget } from '@/shared/utils/formControlTarget';
import { measureBetween, type MeasurePoint, type Vec3 } from '../measure3d';
import type { MeasureControl } from '../measureControl';
import type { ModelPick } from '../measureModel';
import { pickModel, pickThickness, pickedSurface, snapPick } from '../measureModel';
import { useEndCutMeasure } from '../useEndCutMeasure';

/** Snap radius in screen pixels, widened for touch where there is no hover. */
const SNAP_RADIUS_PX = 10;
const SNAP_RADIUS_TOUCH_PX = 22;
/** Half-length of a point marker's crosshair arms, in screen pixels. */
const MARKER_PX = 7;
const LABEL_PX = 14;
const DELTAS_PX = 11;

const CROSS: Array<Array<[number, number, number]>> = [
  [
    [-MARKER_PX, 0, 0],
    [MARKER_PX, 0, 0],
  ],
  [
    [0, -MARKER_PX, 0],
    [0, MARKER_PX, 0],
  ],
];

const DRAW_ORDER = 10;
/** White with a dark edge reads on every filament color and backdrop. */
const LABEL = {
  color: '#ffffff',
  outlineColor: '#1b1b22',
  anchorX: 'center',
  renderOrder: 1,
  'material-depthTest': false,
} as const;

type Screen = { readonly x: number; readonly y: number };

/** OrbitControls exposes `enabled`; R3F types the default controls opaquely. */
function hasEnabled(value: unknown): value is { enabled: boolean } {
  return typeof value === 'object' && value !== null && 'enabled' in value;
}

function toVector3(p: Vec3): Vector3 {
  return new Vector3(p.x, p.y, p.z);
}

/** Turns its children to the camera, one unit to a screen pixel at every zoom. */
function ScreenSized({ at, children }: { readonly at: Vec3; readonly children: ReactNode }) {
  const ref = useRef<Group>(null);
  useFrame(({ camera, size }) => {
    const group = ref.current;
    if (!group) return;
    group.quaternion.copy(camera.quaternion);
    group.scale.setScalar(mmPerPixel(camera, group.position, size.height));
  });
  return (
    <group ref={ref} position={[at.x, at.y, at.z]} renderOrder={DRAW_ORDER}>
      {children}
    </group>
  );
}

interface MeasureToolProps {
  readonly measure: MeasureControl;
  readonly modelRef: RefObject<Object3D | null>;
  readonly highlight: string;
  /** The plane that cuts the model on screen, so picks land on what shows. */
  readonly cut?: CutPlaneEquation | null;
  /** The cube is in its corner, and clicks there are its own. */
  readonly viewCube?: boolean;
}

export function MeasureTool({
  measure: { active, mode, points, actions },
  modelRef,
  highlight,
  cut = null,
  viewCube = false,
}: MeasureToolProps) {
  const t = useTranslation();
  const { format, symbol } = useMeasureUnit();
  const { camera, gl, size, invalidate, controls, raycaster } = useThree();

  useEndCutMeasure(actions, cut);
  const [hover, setHover] = useState<MeasurePoint | null>(null);

  const pick = useCallback(
    (screen: Screen): ModelPick | null => {
      const model = modelRef.current;
      if (!model) return null;
      const rect = gl.domElement.getBoundingClientRect();
      if (viewCube && isOnViewCube(screen, rect)) return null;
      const ndc = new Vector2(
        ((screen.x - rect.left) / rect.width) * 2 - 1,
        -((screen.y - rect.top) / rect.height) * 2 + 1
      );
      raycaster.setFromCamera(ndc, camera);
      return pickModel(model, raycaster.ray, cut);
    },
    [camera, cut, gl, modelRef, raycaster, viewCube]
  );

  /** Resolve a screen position to a snapped point on the model, or null. */
  const pickPoint = useCallback(
    (screen: Screen, touch: boolean): MeasurePoint | null => {
      const picked = pick(screen);
      if (!picked) return null;
      const reachPx = touch ? SNAP_RADIUS_TOUCH_PX : SNAP_RADIUS_PX;
      const at = toVector3(pickedSurface(picked));
      return snapPick(picked, mmPerPixel(camera, at, size.height) * reachPx);
    },
    [camera, pick, size.height]
  );

  const commit = useCallback(
    (screen: Screen, touch: boolean) => {
      if (actions.now().mode === 'thickness') {
        // From the face hit, unsnapped: the snap reach is wider than a thin
        // wall on screen, so it can land on the hidden inner face's edge, and
        // the probe then crosses the whole bin.
        const picked = pick(screen);
        const span = picked && pickThickness(picked);
        // No material behind the face is a real answer, so leave whatever was
        // measured before rather than replacing it with a half-measurement.
        if (span) actions.setPoints([span.from, span.to]);
        return;
      }
      const point = pickPoint(screen, touch);
      if (point) actions.addPoint(point);
    },
    [pick, pickPoint, actions]
  );

  // ── Pointer plumbing ───────────────────────────────────────────────
  //
  // The in-flight gesture lives in a ref, not in the effect's closure: the
  // effect re-registers whenever any of its dependencies change identity, and
  // a re-register mid-drag would otherwise reset the gesture and strand
  // OrbitControls disabled.
  const gestureRef = useRef({ x: 0, y: 0, id: -1, moved: false, scrub: false, anchored: false });
  const hoverFrameRef = useRef(0);

  useEffect(() => {
    const el = gl.domElement;
    const down = gestureRef.current;

    const setControls = (enabled: boolean): void => {
      if (hasEnabled(controls)) controls.enabled = enabled;
    };

    const scrubTo = (e: PointerEvent): void => {
      const point = pickPoint({ x: e.clientX, y: e.clientY }, false);
      if (!point) return;
      const { mode: current, points: placed } = actions.now();
      if (down.anchored) {
        // Without a first point, the measurement was cleared during this drag.
        if (placed.length > 0) actions.setPoints([placed[0], point]);
        return;
      }
      down.anchored = true;
      if (current !== 'points') actions.setMode('points');
      actions.setPoints([point]);
    };

    const onPointerDown = (e: PointerEvent): void => {
      // A second finger makes it a pinch, however little either of them moves.
      if (!e.isPrimary) {
        down.moved = true;
        return;
      }
      // Shift+drag is the transient path and works even with the tool off; it
      // has no touch equivalent, so it is gated to a mouse.
      const scrub = e.shiftKey && e.pointerType === 'mouse';
      if (!actions.now().active && !scrub) return;
      down.x = e.clientX;
      down.y = e.clientY;
      down.id = e.pointerId;
      down.moved = false;
      down.scrub = scrub;
      down.anchored = false;
      if (scrub) {
        // Suspend orbit for the drag, else the camera moves under the ruler.
        setControls(false);
        scrubTo(e);
      }
    };

    const onPointerMove = (e: PointerEvent): void => {
      if (down.id === e.pointerId) {
        const travel = Math.hypot(e.clientX - down.x, e.clientY - down.y);
        if (isDrag(travel, e.pointerType === 'touch')) down.moved = true;
        if (down.scrub) {
          scrubTo(e);
          return;
        }
      }
      if (!actions.now().active || e.pointerType === 'touch') return;
      // One pick per frame. The raycast walks every triangle, measured at
      // ~4.6ms over 300k, so roughly a quarter of a frame on the densest bins.
      // Pointermove fires far more often than this canvas redraws, so the frame
      // throttle is what bounds it; a BVH is the next step if it stops being.
      if (hoverFrameRef.current !== 0) return;
      hoverFrameRef.current = requestAnimationFrame(() => {
        hoverFrameRef.current = 0;
        setHover(pickPoint({ x: e.clientX, y: e.clientY }, false));
        invalidate();
      });
    };

    const onPointerUp = (e: PointerEvent): void => {
      if (down.id !== e.pointerId) return;
      const wasScrub = down.scrub;
      const moved = down.moved;
      down.id = -1;
      down.scrub = false;
      if (wasScrub) {
        setControls(true);
        invalidate();
        return;
      }
      // A drag was an orbit, not a pick. Timing would misread a slow, deliberate
      // tap as a drag; travel does not.
      if (moved) return;
      commit({ x: e.clientX, y: e.clientY }, e.pointerType === 'touch');
      invalidate();
    };

    const onPointerLeave = (): void => {
      // Guarded because these listeners stay registered for everyone, so that
      // shift+drag works without entering the tool. An unguarded `invalidate`
      // here would schedule a canvas render on every pointer-leave for users
      // who never opened the ruler, on a frameloop that only draws on demand.
      if (!actions.now().active) return;
      setHover(null);
      invalidate();
    };

    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || e.defaultPrevented || isTextEntryTarget(e.target)) return;
      const live = actions.now();
      if (!live.active && live.points.length === 0) return;
      e.preventDefault();
      // First Escape drops the measurement, a second exits the tool, so an
      // accidental pick does not cost the mode.
      if (live.points.length > 0) actions.clear();
      else actions.setActive(false);
      invalidate();
    };

    el.addEventListener('pointerdown', onPointerDown);
    el.addEventListener('pointermove', onPointerMove);
    el.addEventListener('pointerleave', onPointerLeave);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      if (hoverFrameRef.current !== 0) {
        cancelAnimationFrame(hoverFrameRef.current);
        hoverFrameRef.current = 0;
      }
      // Deliberately does NOT touch orbit. This cleanup runs on every
      // dependency change, not only on unmount, so releasing here would hand
      // the camera back mid-drag and let it swing under the ruler. The
      // unmount-only effect below owns the release.
      el.removeEventListener('pointerdown', onPointerDown);
      el.removeEventListener('pointermove', onPointerMove);
      el.removeEventListener('pointerleave', onPointerLeave);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [gl, controls, pickPoint, commit, invalidate, actions]);

  // Release orbit if the component goes away mid-scrub, which would otherwise
  // leave the camera permanently frozen with nothing naming the cause. Empty
  // deps so this cleanup runs on unmount and never on a re-register; the
  // controls object is read through a ref because it is not a dependency here.
  const controlsRef = useRef<unknown>(null);
  useEffect(() => {
    controlsRef.current = controls;
  }, [controls]);
  useEffect(
    () => () => {
      const held = controlsRef.current;
      if (gestureRef.current.scrub && hasEnabled(held)) held.enabled = true;
    },
    []
  );

  // ── Drawing ────────────────────────────────────────────────────────
  // Hover is DERIVED away when the tool is off rather than cleared in an
  // effect: a stale value cannot show through, and there is no extra render.
  const liveHover = active ? hover : null;
  const anchor = points.length > 0 ? points[0] : null;
  const end = points.length > 1 ? points[1] : active && mode === 'points' ? liveHover : null;
  const span = anchor && end ? measureBetween(anchor, end) : null;

  const marks = [...points];
  if (mode === 'points' && liveHover && points.length < 2) marks.push(liveHover);

  if (!active && points.length === 0) return null;

  const label =
    span &&
    (mode === 'thickness'
      ? t('binDesigner.measure.thicknessValue', { value: format(span.distance), unit: symbol })
      : t('binDesigner.measure.distanceValue', { value: format(span.distance), unit: symbol }));
  const deltas =
    span && mode === 'points'
      ? t('binDesigner.measure.deltas', {
          dx: format(span.dx),
          dy: format(span.dy),
          dz: format(span.dz),
          unit: symbol,
        })
      : null;

  const mid =
    anchor && end && span && span.distance > 0
      ? { x: (anchor.x + end.x) / 2, y: (anchor.y + end.y) / 2, z: (anchor.z + end.z) / 2 }
      : null;

  return (
    <group renderOrder={DRAW_ORDER}>
      {marks.map((p, i) => (
        <ScreenSized key={i} at={p}>
          {CROSS.map((arm, a) => (
            <Line
              key={a}
              points={arm}
              color={highlight}
              lineWidth={1.5}
              depthTest={false}
              transparent
            />
          ))}
        </ScreenSized>
      ))}

      {anchor && end && (
        <Line
          points={[
            [anchor.x, anchor.y, anchor.z],
            [end.x, end.y, end.z],
          ]}
          color={highlight}
          lineWidth={2}
          dashed={points.length < 2}
          dashSize={1.5}
          gapSize={1}
          depthTest={false}
          transparent
        />
      )}

      {mid && label && (
        <ScreenSized at={mid}>
          <SceneText
            {...LABEL}
            position={[0, 5, 0]}
            fontSize={LABEL_PX}
            outlineWidth={LABEL_PX * 0.16}
            anchorY="bottom"
          >
            {label}
          </SceneText>
          {deltas && (
            <SceneText
              {...LABEL}
              position={[0, -5, 0]}
              fontSize={DELTAS_PX}
              outlineWidth={DELTAS_PX * 0.16}
              anchorY="top"
            >
              {deltas}
            </SceneText>
          )}
        </ScreenSized>
      )}
    </group>
  );
}
