/**
 * Main-thread font registry and measurer for the designer's type previews.
 *
 * The ghost overlay and the panel specimen have to answer the same questions
 * the worker answers (how big does this caption render, where does its ink
 * land) without a kernel. Both read a face with opentype, so both sides feed the
 * SAME `createTypeMeasurer` and the same `planTypeBlock`. The versions must stay
 * equal too: the worker gets its opentype from brepjs, which the page must not
 * load for this.
 *
 * Loading is lazy and fire-and-forget: faces arrive over the network, and a
 * preview that is briefly absent is a far better failure than one drawn from
 * guessed metrics. Callers subscribe and re-render when a face lands.
 */

import type { TextFontFamily } from '@/shared/types/bin';
import { TEXT_FONT_URLS } from '@/shared/fonts/fontAssets';
import { createTypeMeasurer, type GlyphFont, type TypeMeasurer } from '@/shared/utils/typePlan';

type ParseFont = (buffer: ArrayBuffer) => GlyphFont;

let parserPromise: Promise<ParseFont> | null = null;
let measurer: TypeMeasurer | null = null;
const fonts = new Map<TextFontFamily, GlyphFont>();
const failed = new Set<TextFontFamily>();
const loads = new Map<TextFontFamily, Promise<void>>();
const listeners = new Set<() => void>();
let version = 0;

function notify(): void {
  version += 1;
  for (const listener of listeners) listener();
}

function fontParser(): Promise<ParseFont> {
  // A rejected import is not cached: offline, the chunk fails once, and a
  // retry has to fetch it again rather than await the same rejection.
  parserPromise ??= import('opentype.js').then(
    ({ parse }) => parse,
    (error: unknown) => {
      parserPromise = null;
      throw error;
    }
  );
  return parserPromise;
}

async function loadFamily(family: TextFontFamily): Promise<void> {
  try {
    const parse = await fontParser();
    const response = await fetch(TEXT_FONT_URLS[family]);
    if (!response.ok) return;
    fonts.set(family, parse(await response.arrayBuffer()));
    // Created once, it simply sees more faces as they arrive.
    measurer ??= createTypeMeasurer((f) => fonts.get(f));
    notify();
  } catch {
    // A preview is optional. Leaving the family unloaded makes callers fall
    // back to drawing nothing, which is honest; guessing metrics is not.
  } finally {
    // `loads` tracks what is IN FLIGHT, not what has been attempted: a family
    // that failed has to stay retryable, or one flaky fetch costs the preview
    // for the rest of the session. `fonts` is what records success.
    if (!fonts.has(family)) {
      loads.delete(family);
      failed.add(family);
      notify();
    }
  }
}

/** Start loading any of `families` not already registered. Safe to call every render. */
export function ensureTypeFonts(families: Iterable<TextFontFamily>): void {
  for (const family of families) {
    if (fonts.has(family) || loads.has(family)) continue;
    if (failed.delete(family)) notify();
    loads.set(family, loadFamily(family));
  }
}

/** The measurer once `family` is registered, or `null` when its load failed. */
export async function loadTypeMeasurer(family: TextFontFamily): Promise<TypeMeasurer | null> {
  ensureTypeFonts([family]);
  await loads.get(family);
  return fonts.has(family) ? measurer : null;
}

export function subscribeTypeFonts(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function typeFontsVersion(): number {
  return version;
}

/** The shared measurer, or `null` before any face has registered. */
export function getTypeMeasurer(): TypeMeasurer | null {
  return measurer;
}

/** True once a load of any of `families` failed, until `ensureTypeFonts` retries it. */
export function didTypeFontsFail(families: Iterable<TextFontFamily>): boolean {
  for (const family of families) if (failed.has(family)) return true;
  return false;
}

export function areTypeFontsLoaded(families: Iterable<TextFontFamily>): boolean {
  for (const family of families) if (!fonts.has(family)) return false;
  return true;
}

/** Test seam: drop every registration so a suite can start from nothing. */
export function resetTypeFontsForTest(): void {
  fonts.clear();
  failed.clear();
  loads.clear();
  measurer = null;
  parserPromise = null;
  notify();
}
