/** Migration of persisted bento compartment fields. */

import type { CompartmentConfig, DividerOverride, StashedCompartment } from '../types';
import { TEXT_MAX_LENGTH } from '../types/text';
import { isUsableFootprintMask } from '../utils/compartments';
import { compartmentsAreAdjacent } from '@/shared/utils/compartmentGrid';
import { SLOT_FIELDS } from '@/shared/utils/compartmentRemap';
import { DESIGNER_CONSTRAINTS } from './gridfinity';

/**
 * A stash entry's footprint mask, or undefined for a plain rectangle. Anything
 * the server would reject — wrong length, non-boolean, empty, all-filled, or
 * split into two islands — is dropped rather than repaired, landing the entry on
 * the rectangle the field's absence already means. Dropping beats leaving the
 * mask in place: `drawFootprint` refuses a disconnected footprint, so a kept one
 * would show a shelf chip that silently declines to place.
 */
function cleanFootprintMask(mask: unknown, w: number, h: number): boolean[] | undefined {
  if (!Array.isArray(mask)) return undefined;
  const cells: unknown[] = mask;
  if (cells.some((cell) => typeof cell !== 'boolean')) return undefined;
  const booleans = cells as boolean[];
  return isUsableFootprintMask(booleans, w, h) ? booleans : undefined;
}

/**
 * Sanitize the Bento workspace fields on load, mirroring the server bounds:
 * stash entries need integer cell footprints within the grid ceiling and a
 * clamped label; `drawnUnitCells` may only mark IDs that are 1×1 in `cells`,
 * and `backgroundIds` only IDs that exist, and only in merged-leftover mode. All collapse to absent when empty —
 * an always-present default would shift `communityParamsFingerprint` for every
 * existing design (see `base.tile`).
 */
export function migrateBentoCompartmentFields(config: CompartmentConfig): CompartmentConfig {
  const { stash, drawnUnitCells, backgroundIds, mergeBackground, ...rest } = config;

  // Persisted payloads are untrusted — validate as unknown despite the type.
  const rawStash: readonly unknown[] = Array.isArray(stash) ? stash : [];
  const cleanStash = rawStash
    .filter((entry): entry is StashedCompartment => {
      if (typeof entry !== 'object' || entry === null) return false;
      const e = entry as Record<string, unknown>;
      return (
        typeof e.w === 'number' &&
        Number.isInteger(e.w) &&
        typeof e.h === 'number' &&
        Number.isInteger(e.h) &&
        e.w >= 1 &&
        e.h >= 1 &&
        e.w <= DESIGNER_CONSTRAINTS.MAX_COMPARTMENT_GRID &&
        e.h <= DESIGNER_CONSTRAINTS.MAX_COMPARTMENT_GRID
      );
    })
    .slice(0, DESIGNER_CONSTRAINTS.MAX_STASH_ENTRIES)
    .map(({ w, h, cells, label }) => {
      const clamped = typeof label === 'string' ? label.slice(0, TEXT_MAX_LENGTH) : '';
      const mask = cleanFootprintMask(cells, w, h);
      return {
        w,
        h,
        ...(mask ? { cells: mask } : {}),
        ...(clamped.length > 0 ? { label: clamped } : {}),
      };
    });

  const counts = new Map<number, number>();
  for (const id of config.cells) {
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  const cleanDrawn = [
    ...new Set(
      (Array.isArray(drawnUnitCells) ? drawnUnitCells : []).filter(
        (id): id is number => Number.isInteger(id) && counts.get(id) === 1
      )
    ),
  ].sort((a, b) => a - b);

  // Markers outlive their mode only as a way to demote a drawn compartment to
  // background behind the user's back, so they go with it.
  const cleanBackground =
    mergeBackground === true
      ? [
          ...new Set(
            (Array.isArray(backgroundIds) ? backgroundIds : []).filter(
              (id): id is number => Number.isInteger(id) && counts.has(id)
            )
          ),
        ].sort((a, b) => a - b)
      : [];

  return {
    ...rest,
    ...(mergeBackground === true ? { mergeBackground: true } : {}),
    ...(cleanStash.length > 0 ? { stash: cleanStash } : {}),
    ...(cleanDrawn.length > 0 ? { drawnUnitCells: cleanDrawn } : {}),
    ...(cleanBackground.length > 0 ? { backgroundIds: cleanBackground } : {}),
  };
}

/**
 * The published schema and the importer take a `null` for a compartment with no
 * text, and the sync store takes only strings. Each string keeps its value and
 * its position, empty ones also, so `communityParamsFingerprint` stays the same.
 */
export function migrateCompartmentTexts(config: CompartmentConfig): CompartmentConfig {
  const texts: unknown = config.compartmentTexts;
  if (texts === undefined) return config;
  if (!Array.isArray(texts)) {
    const { compartmentTexts: _drop, ...rest } = config;
    return rest;
  }
  const entries: unknown[] = texts;
  if (entries.every((entry) => typeof entry === 'string')) return config;
  return {
    ...config,
    compartmentTexts: entries.map((entry) => (typeof entry === 'string' ? entry : '')),
  };
}

function isGridSize(count: number): boolean {
  return (
    Number.isInteger(count) && count >= 1 && count <= DESIGNER_CONSTRAINTS.MAX_COMPARTMENT_GRID
  );
}

function joinsNeighbours(config: CompartmentConfig, tilt: unknown): tilt is DividerOverride {
  if (typeof tilt !== 'object' || tilt === null) return false;
  const { compartmentA, compartmentB } = tilt as DividerOverride;
  return compartmentsAreAdjacent(config, compartmentA, compartmentB);
}

/**
 * A design saved by a version that kept these fields past a change of grid can
 * have more entries than cells, or a tilt between compartments that do not
 * touch. The server refuses both, so such a design never syncs.
 */
export function migrateStaleCompartmentData(config: CompartmentConfig): CompartmentConfig {
  const { cols, rows, dividerOverrides } = config;
  // A proposed change comes here before its limits are checked.
  if (!isGridSize(cols) || !isGridSize(rows)) return config;
  // Not `cells.length`: a proposed change arrives with its new size and the old cells.
  const max = cols * rows;
  const trimmed = Object.fromEntries(
    SLOT_FIELDS.flatMap((field) => {
      const slots: unknown = config[field];
      return Array.isArray(slots) && slots.length > max ? [[field, slots.slice(0, max)]] : [];
    })
  );
  const tilts: readonly unknown[] = Array.isArray(dividerOverrides) ? dividerOverrides : [];
  const kept = tilts.filter((tilt) => joinsNeighbours(config, tilt));
  const isTilted = kept.length === tilts.length;
  if (Object.keys(trimmed).length === 0 && isTilted) return config;
  return { ...config, ...trimmed, ...(isTilted ? {} : { dividerOverrides: kept }) };
}

/**
 * A persisted interior fillet radius, clamped to the control's range, or
 * undefined (the key's absence, which means off) for anything unusable.
 */
export function migrateInteriorFilletMm(raw: unknown): number | undefined {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) return undefined;
  return Math.min(
    DESIGNER_CONSTRAINTS.MAX_INTERIOR_FILLET,
    Math.max(DESIGNER_CONSTRAINTS.MIN_INTERIOR_FILLET, raw)
  );
}
