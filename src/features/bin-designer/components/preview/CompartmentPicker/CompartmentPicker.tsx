import type { ThreeEvent } from '@react-three/fiber';
import { useCompartmentPicker } from './useCompartmentPicker';

/**
 * An invisible plane over the compartment openings: the pointer over an
 * opening shows its sizes, and a click pins them until another click or Esc.
 * The whole opening is the target, however dense the grid.
 */
export function CompartmentPicker() {
  const { plane, move, leave, click } = useCompartmentPicker();
  if (!plane) return null;
  const point = (e: ThreeEvent<PointerEvent | MouseEvent>) => {
    const local = e.object.worldToLocal(e.point.clone());
    return { x: local.x, y: local.y, delta: e.delta };
  };
  return (
    <mesh
      position={[plane.x, plane.y, plane.z]}
      onPointerMove={(e) => move(point(e))}
      onPointerOut={leave}
      onClick={(e) => click(point(e))}
    >
      <planeGeometry args={[plane.width, plane.depth]} />
      <meshBasicMaterial visible={false} />
    </mesh>
  );
}
