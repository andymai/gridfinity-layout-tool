import { useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { STAGING_ID } from '@/core/constants';
import { isOk } from '@/core/result';
import { useLayoutStore } from '@/core/store/layout';
import type { DesignId } from '@/core/types';
import {
  designFootprint,
  isLayoutPlaceableDesign,
  listDesigns,
  useCustomBins,
} from '@/features/bin-designer';

/** The few fields of a stored design that a card shows. */
export interface TrayDesign {
  readonly id: DesignId;
  readonly name: string;
  readonly thumbnail: string | null;
  readonly width: number;
  readonly depth: number;
  readonly height: number;
  readonly updatedAt: string;
  /** Bins on the open layout's grid that link to the design. */
  readonly inLayout: number;
  /** The design fits the drawer, as it stands or turned. */
  readonly fits: boolean;
}

type Stored = Omit<TrayDesign, 'inLayout' | 'fits'>;

export interface TrayDesigns {
  /** Null until the first read lands. */
  readonly designs: readonly TrayDesign[] | null;
  /** Placeable designs before the search. */
  readonly total: number;
  readonly failed: boolean;
}

/**
 * Lists every design a layout can hold: those in the open layout first, then
 * the rest, each by last edit. The list reads again when a design registers,
 * because a save in the designer registers it.
 */
export function useTrayDesigns(query: string): TrayDesigns {
  const registry = useCustomBins();
  const [stored, setStored] = useState<readonly Stored[] | null>(null);
  const [failed, setFailed] = useState(false);
  const request = useRef(0);

  useEffect(() => {
    request.current += 1;
    const mine = request.current;
    void listDesigns().then((result) => {
      if (mine !== request.current) return;
      if (!isOk(result)) {
        setFailed(true);
        return;
      }
      setFailed(false);
      // A summary only: imported meshes carry their whole mesh in the record.
      setStored(
        result.value.filter(isLayoutPlaceableDesign).map((design) => {
          const { width, depth, height } = designFootprint(design);
          return {
            id: design.id,
            name: design.name,
            thumbnail: design.thumbnail,
            width,
            depth,
            height,
            updatedAt: design.updatedAt,
          };
        })
      );
    });
  }, [registry]);

  const { bins, drawer } = useLayoutStore(
    useShallow((s) => ({ bins: s.layout.bins, drawer: s.layout.drawer }))
  );

  const designs = useMemo(() => {
    if (stored === null) return null;
    const counts = new Map<string, number>();
    for (const bin of bins) {
      if (bin.linkedDesignId === undefined || bin.layerId === STAGING_ID) continue;
      counts.set(bin.linkedDesignId, (counts.get(bin.linkedDesignId) ?? 0) + 1);
    }
    const needle = query.trim().toLocaleLowerCase();
    return stored
      .filter((d) => needle === '' || d.name.toLocaleLowerCase().includes(needle))
      .map((d) => ({
        ...d,
        inLayout: counts.get(d.id) ?? 0,
        fits:
          (d.width <= drawer.width && d.depth <= drawer.depth) ||
          (d.depth <= drawer.width && d.width <= drawer.depth),
      }))
      .sort(
        (a, b) =>
          Number(b.inLayout > 0) - Number(a.inLayout > 0) || b.updatedAt.localeCompare(a.updatedAt)
      );
  }, [stored, bins, drawer, query]);

  return { designs, total: stored?.length ?? 0, failed };
}
