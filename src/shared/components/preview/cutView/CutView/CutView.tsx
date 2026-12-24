import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import type { ThreeEvent } from '@react-three/fiber';
import { useFrame, useThree } from '@react-three/fiber';
import type { Group, Intersection, Object3D, Raycaster, WebGLRenderer } from 'three';
import { PerspectiveCamera, Vector3 } from 'three';
import { usePreviewColors } from '../../usePreviewColors';
import { CUT_HANDLE } from '../cutHandle';
import type { CutAxis, CutBox } from '../cutPlacement';
import { CutRig, hitsOnKeptHalf, mmPerPixel } from '../cutRig';
import type { ResolvedCut } from '../useCut';
import { VIEW_AID } from '../viewAids';

const HANDLE_ORDER = 12;
const HANDLE_STEP_MM = 0.1;
/** Below this the cut's direction points at the camera and a drag has no length on screen. */
const MIN_PX_PER_MM = 0.05;
const END_ON_SINE = 0.05;
const CONE_WAY = new Vector3(0, 1, 0);
const NO_RAYCAST = (): void => {};
const AXIS: Readonly<Record<CutAxis, readonly [number, number, number]>> = {
  x: [1, 0, 0],
  y: [0, 1, 0],
  z: [0, 0, 1],
};

interface CutSceneProps {
  readonly cut: ResolvedCut;
  readonly highlight: string;
  readonly onModelBox: (box: CutBox) => void;
  readonly onMove?: (offsetMm: number) => void;
}

interface CutViewProps extends Omit<CutSceneProps, 'cut'> {
  readonly modelRef: RefObject<Group | null>;
  readonly cut: ResolvedCut | null;
  readonly children: ReactNode;
}

export function CutView({ children, cut, modelRef, ...scene }: CutViewProps) {
  return (
    <>
      <group ref={modelRef}>{children}</group>
      {cut && <CutScene modelRef={modelRef} cut={cut} {...scene} />}
    </>
  );
}

/** A clipped material draws whole while this is off, which is how a picture shows all of it. */
function setClipping(renderer: WebGLRenderer, enabled: boolean): void {
  renderer.localClippingEnabled = enabled;
}

/**
 * Fiber keeps only the first hit on each mesh, so its own event filter is too
 * late: the hit it would leave out is the only one left.
 */
function filterHits(
  raycaster: Raycaster,
  keep: (hits: Intersection[]) => Intersection[]
): () => void {
  const original = raycaster.intersectObject.bind(raycaster);
  raycaster.intersectObject = <T extends Object3D>(object: Object3D, recursive?: boolean) =>
    keep(original(object, recursive)) as Intersection<T>[];
  return () => {
    raycaster.intersectObject = original;
  };
}

/** Children subscribe first, so at an equal priority the handle would draw where the cut was. */
const BEFORE_HANDLE = -1;

function CutScene({
  modelRef,
  cut,
  highlight,
  onModelBox,
  onMove,
}: CutSceneProps & { readonly modelRef: RefObject<Group | null> }) {
  const { gl, invalidate, raycaster } = useThree();
  const colors = usePreviewColors();
  const [rig] = useState(() => new CutRig());
  const { plane } = cut;

  useEffect(() => {
    setClipping(gl, true);
    return () => {
      setClipping(gl, false);
      rig.dispose();
      invalidate();
    };
  }, [gl, invalidate, rig]);

  const planeRef = useRef(plane);
  useLayoutEffect(() => {
    planeRef.current = plane;
    rig.setPlane(plane);
    invalidate();
  }, [rig, plane, invalidate]);

  useLayoutEffect(() => {
    rig.setColors({
      face: colors.cutFace,
      hatch: colors.cutHatch,
      outline: colors.cutOutline,
      ghost: colors.lineColor,
      frame: highlight,
    });
    invalidate();
  }, [rig, colors, highlight, invalidate]);

  useEffect(
    () => filterHits(raycaster, (hits) => hitsOnKeptHalf(hits, planeRef.current, modelRef.current)),
    [modelRef, raycaster]
  );

  useFrame(({ camera, size }) => {
    if (!modelRef.current) return;
    const box = rig.sync(modelRef.current);
    rig.setScale(camera, size.height);
    if (box) onModelBox(box);
  }, BEFORE_HANDLE);

  return (
    <>
      <primitive object={rig.group} />
      {onMove && <CutHandle rig={rig} cut={cut} color={highlight} onMove={onMove} />}
    </>
  );
}

interface CutDrag {
  readonly startX: number;
  readonly startY: number;
  readonly startOffset: number;
  /** Screen pixels per millimeter along the cut's direction. */
  readonly perMm: { readonly x: number; readonly y: number };
}

function setOrbit(controls: unknown, enabled: boolean): void {
  if (typeof controls === 'object' && controls !== null && 'enabled' in controls) {
    controls.enabled = enabled;
  }
}

function setCursor(element: HTMLElement, cursor: string): void {
  element.style.cursor = cursor;
}

function CutHandle({
  rig,
  cut,
  color,
  onMove,
}: {
  readonly rig: CutRig;
  readonly cut: ResolvedCut;
  readonly color: string;
  readonly onMove: (offsetMm: number) => void;
}) {
  const { gl, get } = useThree();
  const groupRef = useRef<Group>(null);
  const [drag, setDrag] = useState<CutDrag | null>(null);
  const [hovered, setHovered] = useState(false);
  const { axis } = cut.placement;
  const { min, max } = cut.range;
  const [{ sight, way }] = useState(() => ({ sight: new Vector3(), way: new Vector3() }));

  useFrame(({ camera, size }) => {
    const group = groupRef.current;
    if (!group) return;
    group.position.copy(rig.handleAt);
    group.scale.setScalar(mmPerPixel(camera, group.position, size.height));
    // Lies flat to the screen along the way the cut moves there, so it keeps
    // its shape. Seen end on, there is no such way and nothing to drag.
    camera.getWorldDirection(sight);
    if (camera instanceof PerspectiveCamera) {
      sight.copy(group.position).sub(camera.position).normalize();
    }
    way.set(...AXIS[axis]);
    way.addScaledVector(sight, -sight.dot(way));
    group.visible = way.length() > END_ON_SINE;
    if (group.visible) group.quaternion.setFromUnitVectors(CONE_WAY, way.normalize());
  });

  useEffect(() => {
    if (!drag) return;
    const { perMm } = drag;
    const lengthSq = perMm.x ** 2 + perMm.y ** 2;
    const move = (e: PointerEvent): void => {
      const mm =
        ((e.clientX - drag.startX) * perMm.x + (e.clientY - drag.startY) * perMm.y) / lengthSq;
      const stepped = Math.round((drag.startOffset + mm) / HANDLE_STEP_MM) * HANDLE_STEP_MM;
      onMove(Math.min(max, Math.max(min, Number(stepped.toFixed(1)))));
    };
    const stop = (): void => setDrag(null);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
    };
  }, [drag, max, min, onMove]);

  const dragging = drag !== null;
  useEffect(() => {
    if (!dragging) return;
    setOrbit(get().controls, false);
    return () => setOrbit(get().controls, true);
  }, [dragging, get]);

  useEffect(() => {
    if (!dragging && !hovered) return;
    setCursor(gl.domElement, dragging ? 'grabbing' : 'grab');
    return () => setCursor(gl.domElement, '');
  }, [dragging, gl, hovered]);

  const start = useCallback(
    (e: ThreeEvent<PointerEvent>) => {
      if (e.button !== 0 || groupRef.current?.visible === false) return;
      e.stopPropagation();
      const { camera, size } = get();
      const from = rig.handleAt.clone().project(camera);
      const to = rig.handleAt
        .clone()
        .add(new Vector3(...AXIS[axis]))
        .project(camera);
      const perMm = {
        x: ((to.x - from.x) * size.width) / 2,
        y: ((from.y - to.y) * size.height) / 2,
      };
      if (Math.hypot(perMm.x, perMm.y) < MIN_PX_PER_MM) return;
      setDrag({
        startX: e.nativeEvent.clientX,
        startY: e.nativeEvent.clientY,
        startOffset: cut.offsetMm,
        perMm,
      });
    },
    [axis, cut.offsetMm, get, rig]
  );

  const big = hovered || dragging;

  return (
    <group ref={groupRef} userData={VIEW_AID}>
      <mesh
        {...CUT_HANDLE}
        onPointerDown={start}
        onPointerOver={(e) => {
          if (!groupRef.current?.visible) return;
          e.stopPropagation();
          setHovered(true);
        }}
        onPointerOut={() => setHovered(false)}
      >
        <sphereGeometry args={[30, 12, 8]} />
        <meshBasicMaterial visible={false} />
      </mesh>
      <group scale={big ? 1.2 : 1}>
        {[1, -1].map((end) => (
          <mesh
            key={end}
            position={[0, end * 19, 0]}
            rotation={[end === 1 ? 0 : Math.PI, 0, 0]}
            renderOrder={HANDLE_ORDER}
            raycast={NO_RAYCAST}
          >
            <coneGeometry args={[8, 16, 24]} />
            <meshBasicMaterial color={color} depthTest={false} transparent toneMapped={false} />
          </mesh>
        ))}
        <mesh renderOrder={HANDLE_ORDER} raycast={NO_RAYCAST}>
          <cylinderGeometry args={[2.5, 2.5, 24, 12]} />
          <meshBasicMaterial color={color} depthTest={false} transparent toneMapped={false} />
        </mesh>
      </group>
    </group>
  );
}
