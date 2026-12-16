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
import {
  binDimensions,
  cutoutInterior,
  loadDesign,
  placedBuildProblem,
  useCustomBins,
  type SavedDesign,
} from '@/features/bin-designer';
import { effectiveLabelSocketClearance } from '@/shared/constants/labelPlates';
import type { LabelPlateWidthU } from '@/shared/constants/labelPlates';
import {
  layoutUnitsKey,
  unitsForPlacement,
  withLayoutUnits,
} from '@/shared/generation/layoutUnits';
import type { LayoutUnits } from '@/shared/generation/layoutUnits';
import { useLayoutUnits } from '@/shared/hooks/useLayoutUnits';
import type { BinParams } from '@/shared/types/bin';
import { useSettingsStore } from '@/core/store';
import { planLabelPlates } from '@/shared/utils/labelSocketPlan';
import type { LabelPlatePlanEntry } from '@/shared/utils/labelSocketPlan';
import { blankCaptionSlot } from '@/shared/utils/placedCaption';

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

/** One design in one set of units, at the nozzle that cuts its sockets. */
interface LabelRequest {
  readonly id: DesignId;
  readonly updatedAt: string;
  readonly units: LayoutUnits;
  readonly nozzleSizeMm: number;
}

// Keyed by design id so repeated re-saves replace entries instead of
// accumulating. A stale in-flight load can briefly overwrite a fresher entry,
// in which case the next effect run re-enqueues the fresh load: it converges
// in one pass. plateSet null = not socket-mode, no fitting plate, or failed to
// load.
interface CacheEntry {
  readonly updatedAt: string;
  readonly infos: Map<string, DesignLabelInfo>;
}
const labelInfoCache = new Map<DesignId, CacheEntry>();
const inFlight = new Set<string>();

function cachedInfo({ id, updatedAt }: LabelRequest, key: string): DesignLabelInfo | undefined {
  const entry = labelInfoCache.get(id);
  return entry?.updatedAt === updatedAt ? entry.infos.get(key) : undefined;
}

function cacheInfo({ id, updatedAt }: LabelRequest, key: string, info: DesignLabelInfo): void {
  const entry = labelInfoCache.get(id);
  if (entry?.updatedAt === updatedAt) entry.infos.set(key, info);
  else labelInfoCache.set(id, { updatedAt, infos: new Map([[key, info]]) });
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

function computeLabelInfo(
  design: SavedDesign,
  { units, nozzleSizeMm }: LabelRequest
): DesignLabelInfo {
  if (!design.params) return INERT_INFO;
  const params = withLayoutUnits(design.params, units);
  if (placedBuildProblem(params) !== null) return INERT_INFO;
  const clearanceMm = effectiveLabelSocketClearance(nozzleSizeMm, params.label.plateFitOffset);
  // Expanded interior, matching the worker's socket frame (see
  // `useCutoutSocketPlan`).
  const inner = cutoutInterior(params);
  const planned = planLabelPlates({
    params,
    innerWmm: inner.innerW,
    innerDmm: inner.innerD,
    wallHeightMm: binDimensions(params).wallHeight,
    clearanceMm,
  });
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
  if (inFlight.has(key)) return;
  inFlight.add(key);
  void loadDesign(request.id)
    .then((result) => {
      cacheInfo(request, key, isOk(result) ? computeLabelInfo(result.value, request) : INERT_INFO);
    })
    .catch(() => {
      cacheInfo(request, key, INERT_INFO);
    })
    .finally(() => {
      inFlight.delete(key);
      onSettled();
    });
}

/**
 * Resolve what every linked bin's label tabs mean for the print list —
 * swappable plate requirements, and whether the tabs carry any text at all.
 * Keyed by bin, as a turned bin on a non-square grid can need other plates than
 * the same design unturned. Bins whose design is still loading are absent from
 * the returned map. One that failed to load resolves to the inert entry (no plates, no warning) so a storage error
 * cannot fabricate a blank-tab warning against a design nobody could read.
 */
export function useLabelPlateCounts(bins: Bin[]): ReadonlyMap<BinId, DesignLabelInfo> {
  const registry = useCustomBins();
  const units = useLayoutUnits();
  const [loadTick, setLoadTick] = useState(0);
  // In the cache key so a nozzle change recomputes plate widths at the new
  // socket clearance (a wider nozzle can drop a compartment from 2U to 1U).
  const nozzleSizeMm = useSettingsStore((s) => s.settings.printSettings.nozzleSizeMm);

  const { requests, keyByBin } = useMemo(() => {
    const registryById = new Map(registry.map((ref) => [ref.id, ref]));
    const requests = new Map<string, LabelRequest>();
    const keyByBin = new Map<BinId, string>();
    for (const bin of bins) {
      const ref =
        bin.linkedDesignId === undefined ? undefined : registryById.get(bin.linkedDesignId);
      if (!ref) continue;
      const { id, updatedAt } = ref;
      const placedUnits = unitsForPlacement(units, bin, ref);
      // Quantize the nozzle so float noise can't fragment the cache key.
      const key = `${id}:${updatedAt}:n${nozzleSizeMm.toFixed(3)}:${layoutUnitsKey(placedUnits)}`;
      keyByBin.set(bin.id, key);
      if (!requests.has(key)) {
        requests.set(key, { id, updatedAt, units: placedUnits, nozzleSizeMm });
      }
    }
    return { requests, keyByBin };
  }, [bins, registry, units, nozzleSizeMm]);

  useEffect(() => {
    let cancelled = false;
    const onSettled = (): void => {
      if (!cancelled) setLoadTick((tick) => tick + 1);
    };
    for (const [key, request] of requests) {
      if (cachedInfo(request, key) === undefined) enqueueLoad(request, key, onSettled);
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
      const info = request && cachedInfo(request, key);
      if (info) infos.set(id, info);
    }
    return infos;
  }, [requests, keyByBin, loadTick]);
}
