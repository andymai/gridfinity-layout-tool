/**
 * Count the swappable label plates each socket-mode linked design needs, for
 * surfacing plate counts in the print list.
 *
 * Loads linked designs from storage (results cached module-wide for each save
 * of a design, so a re-save invalidates naturally) and derives the plate set
 * through the same `planLabelPlates` math that cuts the sockets
 * and packs the layout export — the counts can never disagree with what the
 * ZIP export ships.
 */

import { useEffect, useMemo, useState } from 'react';
import type { Bin, BinId, DesignId } from '@/core/types';
import { isOk } from '@/core/result';
import { useCustomBins } from '@/features/bin-designer/hooks/useCustomBins';
import { loadDesign } from '@/features/bin-designer/storage/DesignerStorage';
import type { SavedDesign } from '@/features/bin-designer/types';
import { designLabelPlates } from '@/features/bin-designer/utils/placedLabelPlates';
import { placedBuildProblem } from '@/features/bin-designer/utils/validation';
import { DESIGNER_CONSTRAINTS } from '@/shared/constants/bin';
import type { LabelPlateWidthU } from '@/shared/constants/labelPlates';
import { useLayoutUnits } from '@/shared/hooks/useLayoutUnits';
import type { BinParams } from '@/shared/types/bin';
import { useSettingsStore } from '@/core/store';
import { useLayoutStore } from '@/core/store/layout';
import type { LabelPlatePlanEntry } from '@/shared/utils/labelSocketPlan';
import { placedBinExport, placementKey } from '@/shared/utils/placedBinExport';
import type { PlacementLayout } from '@/shared/utils/placedBinExport';
import { blankCaptionSlot, placementCaption } from '@/shared/utils/placedCaption';
import { loadCaptionFit } from '@/shared/utils/placedCaptionFit';
import type { CaptionFit } from '@/shared/utils/placedCaptionFit';

/**
 * What a linked design's label tabs mean for the print list.
 *
 * `tabsWithoutText` is deliberately a design-level fact, not a per-tab count:
 * counting individual blank tabs needs the worker's tab plan (which compartments
 * can actually host one), and a count that guesses would over-report. "Tabs are
 * on and nothing is written on any of them" is exact, and it is the failure the
 * old collapsed-list hierarchy actually produced.
 */
export interface DesignLabelInfo {
  readonly plateSet: DesignPlateSet | null;
  readonly tabsWithoutText: boolean;
  /**
   * The design's one caption is blank, so a linked bin with a layout label
   * prints that label there instead (`withPlacedCaption`).
   */
  readonly blankCaptionTakesBinLabel: boolean;
  /** Whether a layout label prints there. Absent for a bin with no label, and when unknown. */
  readonly binLabelFits?: CaptionFit;
}

const INERT_INFO: DesignLabelInfo = {
  plateSet: null,
  tabsWithoutText: false,
  blankCaptionTakesBinLabel: false,
};

/** The plates one placed bin of a socket-mode design needs. */
export interface DesignPlateSet {
  readonly perBin: number;
  /** Plate widths in U, one entry per plate. */
  readonly widthsU: readonly LabelPlateWidthU[];
}

/** One design as `bin` places it, at the nozzle that cuts its sockets. */
interface LabelRequest {
  readonly id: DesignId;
  readonly updatedAt: string;
  readonly bin: Bin;
  readonly layout: PlacementLayout;
  readonly nozzleSizeMm: number;
  readonly isLabelled: boolean;
}

// Keyed by design id so repeated re-saves replace entries instead of
// accumulating. A stale in-flight load can briefly overwrite a fresher entry,
// in which case the next effect run re-enqueues the fresh load: it converges
// in one pass. plateSet null = not socket-mode, no fitting plate, or failed to
// load.
interface CacheEntry {
  readonly updatedAt: string;
  readonly infos: Map<string, CachedInfo>;
}

interface CachedInfo {
  readonly info: DesignLabelInfo;
  /** False until the label fit is known, so the next request loads a failed font again. */
  readonly isComplete: boolean;
}
const labelInfoCache = new Map<DesignId, CacheEntry>();
const inFlight = new Map<string, Set<() => void>>();

function cachedInfo({ id, updatedAt }: LabelRequest, key: string): CachedInfo | undefined {
  const entry = labelInfoCache.get(id);
  return entry?.updatedAt === updatedAt ? entry.infos.get(key) : undefined;
}

function cacheInfo({ id, updatedAt }: LabelRequest, key: string, cached: CachedInfo): void {
  const entry = labelInfoCache.get(id);
  if (entry?.updatedAt === updatedAt) entry.infos.set(key, cached);
  else labelInfoCache.set(id, { updatedAt, infos: new Map([[key, cached]]) });
}

/** Reset module state. @internal — for tests only. */
export function clearLabelPlateCountCache(): void {
  labelInfoCache.clear();
  inFlight.clear();
}

// Socket mode prints its captions on plates, one per tab the worker builds, so
// the planned plates are exactly what prints. Text mode engraves exactly ONE of
// the two caption arrays, chosen by `label.span`, and nothing copies captions
// across when it is toggled: requiring both to be empty would stay silent on a
// span design whose rows are blank while stale compartment captions linger,
// which is the case the warning exists for.
function printedLabelTexts(
  params: BinParams,
  planned: readonly LabelPlatePlanEntry[]
): readonly string[] {
  if ((params.label.mode ?? 'text') === 'socket' && planned.length > 0) {
    return planned.map((p) => p.text);
  }
  return params.label.span === true
    ? (params.label.rowTexts ?? [])
    : (params.compartments.compartmentTexts ?? []);
}

/** The design as it is built at the bin's place, or null when it is not built there. */
function placedParams(design: SavedDesign, { bin, layout }: LabelRequest): BinParams | null {
  if (!design.params) return null;
  const { width, depth, compartments } = design.params;
  const { MAX_DIMENSION, MAX_COMPARTMENT_GRID } = DESIGNER_CONSTRAINTS;
  // The plan goes over each grid unit and each cell. Not a number compares as false.
  if (!(Math.max(width, depth) <= MAX_DIMENSION)) return null;
  if (!(Math.max(compartments.cols, compartments.rows) <= MAX_COMPARTMENT_GRID)) return null;
  // Without the label, as bins with different labels share this entry.
  const { params } = placedBinExport({ ...bin, label: '' }, design.params, layout);
  return placedBuildProblem(params) === null ? params : null;
}

function computeLabelInfo(params: BinParams, nozzleSizeMm: number): DesignLabelInfo {
  const planned = designLabelPlates(params, nozzleSizeMm);
  const tabsWithoutText =
    params.label.enabled && !printedLabelTexts(params, planned).some((t) => t.trim() !== '');
  const plateSet =
    planned.length === 0 ? null : { perBin: planned.length, widthsU: planned.map((p) => p.widthU) };
  return {
    plateSet,
    tabsWithoutText,
    blankCaptionTakesBinLabel: blankCaptionSlot(params, nozzleSizeMm) !== null,
  };
}

function enqueueLoad(request: LabelRequest, key: string, onSettled: () => void): void {
  const waiting = inFlight.get(key);
  if (waiting) {
    waiting.add(onSettled);
    return;
  }
  const settled = new Set([onSettled]);
  inFlight.set(key, settled);
  void loadDesign(request.id)
    .then(async (result) => {
      const params = isOk(result) ? placedParams(result.value, request) : null;
      if (params === null) {
        cacheInfo(request, key, { info: INERT_INFO, isComplete: true });
        return;
      }
      const info = computeLabelInfo(params, request.nozzleSizeMm);
      cacheInfo(request, key, { info, isComplete: !request.isLabelled });
      if (!request.isLabelled) return;

      // The plate counts do not wait for a font.
      settled.forEach((notify) => notify());
      try {
        const binLabelFits = await loadCaptionFit(params, request.nozzleSizeMm);
        // A slow font can come after a newer version of the design.
        if (cachedInfo(request, key)?.info !== info) return;
        cacheInfo(request, key, {
          info: binLabelFits ? { ...info, binLabelFits } : info,
          isComplete: true,
        });
      } catch {
        // The entry stays incomplete, and the print list gives no warning about the fit.
      }
    })
    .catch(() => {
      cacheInfo(request, key, { info: INERT_INFO, isComplete: true });
    })
    .finally(() => {
      inFlight.delete(key);
      settled.forEach((notify) => notify());
    });
}

/**
 * Resolve what every linked bin's label tabs mean for the print list —
 * swappable plate requirements, and whether the tabs carry any text at all.
 * Keyed by bin, as a bin that stands turned or reaches into the drawer margin
 * can need other plates than another bin of its design. Bins whose design is
 * still loading are absent from the returned map. One that failed to load
 * resolves to the inert entry (no plates, no warning) so a storage error cannot
 * fabricate a blank-tab warning against a design nobody could read.
 *
 * Reads the designs from storage. For a bin with a label it also downloads the
 * font of the design's caption, and `binLabelFits` comes after that.
 */
export function useLabelPlateCounts(bins: Bin[]): ReadonlyMap<BinId, DesignLabelInfo> {
  const registry = useCustomBins();
  const units = useLayoutUnits();
  const drawer = useLayoutStore((s) => s.layout.drawer);
  const baseplateParams = useLayoutStore((s) => s.layout.baseplateParams);
  const [loadTick, setLoadTick] = useState(0);
  // In the cache key so a nozzle change recomputes plate widths at the new
  // socket clearance (a wider nozzle can drop a compartment from 2U to 1U).
  const nozzleSizeMm = useSettingsStore((s) => s.settings.printSettings.nozzleSizeMm);

  const { requests, keyByBin } = useMemo(() => {
    const registryById = new Map(registry.map((ref) => [ref.id, ref]));
    const requests = new Map<string, LabelRequest>();
    const keyByBin = new Map<BinId, string>();
    const layout = { ...units, drawer, baseplateParams };
    for (const bin of bins) {
      const ref =
        bin.linkedDesignId === undefined ? undefined : registryById.get(bin.linkedDesignId);
      if (!ref) continue;
      const { id, updatedAt } = ref;
      const isLabelled = placementCaption(bin.label) !== null;
      // Quantize the nozzle so float noise can't fragment the cache key.
      const key = `${id}:${updatedAt}:n${nozzleSizeMm.toFixed(3)}:${isLabelled ? 'l:' : ''}${placementKey(bin, layout)}`;
      keyByBin.set(bin.id, key);
      if (!requests.has(key)) {
        requests.set(key, { id, updatedAt, bin, layout, nozzleSizeMm, isLabelled });
      }
    }
    return { requests, keyByBin };
  }, [bins, registry, units, drawer, baseplateParams, nozzleSizeMm]);

  useEffect(() => {
    let cancelled = false;
    const onSettled = (): void => {
      if (!cancelled) setLoadTick((tick) => tick + 1);
    };
    for (const [key, request] of requests) {
      if (!cachedInfo(request, key)?.isComplete) enqueueLoad(request, key, onSettled);
    }
    return () => {
      cancelled = true;
    };
  }, [requests]);

  return useMemo(() => {
    // loadTick re-runs this memo when async loads land in the cache.
    void loadTick;
    const infos = new Map<BinId, DesignLabelInfo>();
    for (const [id, key] of keyByBin) {
      const request = requests.get(key);
      const cached = request && cachedInfo(request, key);
      if (cached) infos.set(id, cached.info);
    }
    return infos;
  }, [requests, keyByBin, loadTick]);
}
