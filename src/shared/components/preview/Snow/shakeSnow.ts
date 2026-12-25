type Shake = () => void;

const previews = new Set<Shake>();

/** Shakes the snow in each open preview, as a fast turn of the view does. */
export function shakeSnow(): void {
  for (const shake of previews) shake();
}

export function onShakeSnow(shake: Shake): () => void {
  previews.add(shake);
  return () => void previews.delete(shake);
}
