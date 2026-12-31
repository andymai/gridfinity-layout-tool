import { useCallback, useState } from 'react';

/** What a texture did to a thin part, until the part or the design changes. */
export function useRaisedThickness(
  designId: string | null,
  thicknessMm: number,
  raisedToMm: number
): { readonly fromMm: number | null; readonly note: (fromMm: number | null) => void } {
  const [raised, setRaised] = useState<{ designId: string | null; fromMm: number } | null>(null);
  // Dropped for good, so that a later return to the same thickness brings no stale note.
  if (raised && (raised.designId !== designId || thicknessMm !== raisedToMm)) setRaised(null);
  const note = useCallback(
    (fromMm: number | null) => setRaised(fromMm === null ? null : { designId, fromMm }),
    [designId]
  );
  return { fromMm: raised?.fromMm ?? null, note };
}
