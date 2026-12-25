import type { Object3D } from 'three';
import type { HideablePart } from '@/features/bin-designer/types';

/** `userData` for the mesh of a part that is printed apart from the bin. */
export const loosePart = (part: HideablePart) => ({ loosePart: part });

export function loosePartOf(object: Object3D): HideablePart | null {
  const { loosePart: part } = object.userData as Partial<ReturnType<typeof loosePart>>;
  return part ?? null;
}
