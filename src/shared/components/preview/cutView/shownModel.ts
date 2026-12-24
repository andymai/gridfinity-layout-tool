import { Box3 } from 'three';
import type { BufferGeometry, LineSegments, Material, Mesh, Object3D } from 'three';
import { isModelPart } from './viewAids';

/** Selection chrome and generation ghosts draw at 2 and up; the model stays below. */
const CHROME_ORDER = 2;

type WithMaterial = Object3D & { material: Material | Material[]; geometry: BufferGeometry };

function hasMaterial(object: Object3D): object is WithMaterial {
  return 'material' in object && 'geometry' in object;
}

const isInstanced = (geometry: BufferGeometry): boolean =>
  'isInstancedBufferGeometry' in geometry && geometry.isInstancedBufferGeometry === true;

const isMesh = (object: Object3D): object is Mesh => 'isMesh' in object && object.isMesh === true;
const isLines = (object: Object3D): object is LineSegments =>
  'isLineSegments' in object && object.isLineSegments === true;

function levelsOf(object: Object3D): readonly Object3D[] | null {
  if (!('isLOD' in object) || !('levels' in object)) return null;
  return (object.levels as readonly { readonly object: Object3D }[]).map((level) => level.object);
}

export interface ShownModel {
  readonly solids: Mesh[];
  readonly lines: LineSegments[];
}

/**
 * The solids and edge lines of the model under `object` that show. `onMaterials`
 * also gets those of the coarser detail levels: three picks a level while it
 * draws, so the finest one stands for them all. Labels are instanced geometry.
 */
export function shownModel(
  object: Object3D,
  onMaterials?: (materials: readonly Material[]) => void
): ShownModel {
  const found: ShownModel = { solids: [], lines: [] };
  const visit = (current: Object3D, counts: boolean): void => {
    const levels = levelsOf(current);
    if (levels) {
      levels.forEach((level, i) => visit(level, counts && i === 0));
      return;
    }
    if (!current.visible && current.parent && !levelsOf(current.parent)) return;
    if (
      hasMaterial(current) &&
      (current.renderOrder < CHROME_ORDER || isModelPart(current)) &&
      !isInstanced(current.geometry) &&
      (isMesh(current) || isLines(current))
    ) {
      const materials: Material[] = Array.isArray(current.material)
        ? current.material
        : [current.material];
      onMaterials?.(materials);
      if (counts && materials.some((material) => material.visible)) {
        if (isMesh(current)) found.solids.push(current);
        else found.lines.push(current);
      }
    }
    for (const child of current.children) visit(child, counts);
  };
  visit(object, true);
  return found;
}

/** The box around `solids`, where the scene has them. */
export function boxAround(solids: readonly Mesh[], box = new Box3()): Box3 {
  box.makeEmpty();
  for (const { geometry, matrixWorld } of solids) {
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    if (geometry.boundingBox) box.union(geometry.boundingBox.clone().applyMatrix4(matrixWorld));
  }
  return box;
}
