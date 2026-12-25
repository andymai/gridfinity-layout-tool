import type {
  Intersection,
  Material,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  Scene,
  WebGLRenderer,
} from 'three';

/**
 * `userData` for a scene object that helps the reader look at the model but is
 * not part of it. Everything under it stays out of pictures and model files.
 */
export const VIEW_AID = { viewAid: true } as const;

export function isViewAid(object: Object3D): boolean {
  return object.userData.viewAid === true;
}

export function isPartOfViewAid(object: Object3D): boolean {
  for (let o: Object3D | null = object; o; o = o.parent) if (isViewAid(o)) return true;
  return false;
}

/**
 * `userData` for a part of the model that draws at the order of the chrome,
 * which a cut would otherwise leave whole.
 */
export const MODEL_PART = { modelPart: true } as const;

export function isModelPart(object: Object3D): boolean {
  return object.userData.modelPart === true;
}

/**
 * `userData` for what a way of looking hides, such as a loose part beside a cut model
 * or the edges in a wireframe. Pictures and model files still have it.
 */
export const IN_PICTURES = { inPictures: true } as const;

export function isInPictures(object: Object3D): boolean {
  return object.userData.inPictures === true;
}

/**
 * `userData` for the edge lines of the model. A model file shows a solid model, so it
 * takes this color and not the one on screen. It has no other lines of the scene.
 */
export const edgesInPictures = (edgeColor: string) => ({ ...IN_PICTURES, edgeColor });

export function pictureEdgeColor({ userData }: Object3D): string | undefined {
  return (userData as Partial<ReturnType<typeof edgesInPictures>>).edgeColor;
}

type Place = readonly [number, number, number];

/** `userData` for a part of the model that the view shows somewhere else than pictures and model files. */
export const inPicturesAt = (place: Place) => ({ inPicturesAt: place });

/** Runs `read` with each part where pictures and model files have it. */
export function withPicturePlaces<T>(scene: Object3D, read: () => T): T {
  const moved: (readonly [Object3D, Place])[] = [];
  scene.traverse((object) => {
    const { inPicturesAt: place } = object.userData as Partial<ReturnType<typeof inPicturesAt>>;
    if (!place) return;
    const { x, y, z } = object.position;
    moved.push([object, [x, y, z]]);
    object.position.set(...place);
  });
  try {
    return read();
  } finally {
    for (const [object, place] of moved) {
      object.position.set(...place);
      // Until the next frame, the framing and the cut read this one.
      object.updateMatrixWorld(true);
    }
  }
}

/** `userData` for the model from before an edit while it fades out over the new one. */
export const FADING_OUT = { fadingOut: true } as const;

export function isFadingOut(object: Object3D): boolean {
  return object.userData.fadingOut === true;
}

/** Visits the scene without its view aids. */
export function traverseModel(object: Object3D, visit: (object: Object3D) => void): void {
  if (isViewAid(object)) return;
  visit(object);
  for (const child of object.children) traverseModel(child, visit);
}

/** Whether a cut hides the surface that a ray hit. */
export function isCutAway({ object, point }: Intersection): boolean {
  const { material = [] } = object as Partial<Mesh>;
  return [material]
    .flat()
    .some(({ clippingPlanes }) => clippingPlanes?.some((p) => p.distanceToPoint(point) < 0));
}

const isWireframe = (material: Material): material is MeshBasicMaterial =>
  'wireframe' in material && material.wireframe === true;

/**
 * Runs `draw` with the whole model showing as a solid, with all that is in pictures and
 * no view aids.
 */
export function withWholeModel<T>(renderer: WebGLRenderer, scene: Scene, draw: () => T): T {
  const clipping = renderer.localClippingEnabled;
  const changed: Object3D[] = [];
  const wires = new Set<MeshBasicMaterial>();
  scene.traverse((object) => {
    const { material = [] } = object as Partial<Mesh>;
    for (const m of [material].flat()) if (isWireframe(m)) wires.add(m);
    if (object.visible ? !isViewAid(object) : !isInPictures(object)) return;
    changed.push(object);
    object.visible = !object.visible;
  });
  renderer.localClippingEnabled = false;
  for (const material of wires) material.wireframe = false;
  try {
    return withPicturePlaces(scene, draw);
  } finally {
    renderer.localClippingEnabled = clipping;
    for (const object of changed) object.visible = !object.visible;
    for (const material of wires) material.wireframe = true;
  }
}
