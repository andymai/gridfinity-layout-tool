import { createContext, useContext, useEffect, useRef } from 'react';
import type { SnowCover, SnowMark } from './snowCover';

export const SnowCoverContext = createContext<SnowCover | null>(null);

/** Null in a preview where it never snows. */
export const useSnowCover = (): SnowCover | null => useContext(SnowCoverContext);

/** Tints or melts the snow on a part for as long as the caller shows. */
export function useSnowMark({ surface, liftMm, color, melts }: SnowMark): void {
  const cover = useSnowCover();
  const owner = useRef({});
  useEffect(
    () => cover?.mark(owner.current, { surface, liftMm, color, melts }),
    [cover, surface, liftMm, color, melts]
  );
}
