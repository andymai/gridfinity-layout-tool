/**
 * Pure SVG → ParsedCutoutSpec[] parser.
 *
 * Parses an SVG string and extracts geometric elements (rect, circle, ellipse,
 * polygon, polyline, path) as intermediate cutout specs. Non-geometric elements
 * (text, image, defs) are ignored.
 *
 * No React, no store, no side effects. Testable with jsdom's DOMParser.
 *
 * Implementation lives in sibling files:
 *   - `svgConvertShapes.ts` — rect/circle/ellipse/polygon/polyline converters
 *   - `svgConvertPath.ts`   — path-element + sub-contour conversion
 *   - `svgArcToBezier.ts`   — arc segment → cubic bezier
 */

import type { Result } from '@/core/result';
import { ok, err } from '@/core/result';
import type { ParsedCutoutSpec, SvgImportError, ViewBox } from './types';
import { MAX_SVG_SHAPES } from './types';
import {
  parseViewBox,
  resolveTransformChain,
  resolveUserUnitToMm,
  type Matrix,
} from '@/shared/utils/svg';
import {
  convertRect,
  convertCircle,
  convertEllipse,
  convertPointsElement,
  wrapSingle,
} from './svgConvertShapes';
import { convertPath } from './svgConvertPath';
import { scaleParsedSpec } from './svgScaleSpec';

export type { ViewBox } from './types';

/**
 * Geometric SVG elements, excluding those inside non-rendered containers.
 * The :not() selectors filter out shapes inside defs, clipPath, mask, symbol, and pattern.
 */
const GEOMETRIC_SELECTOR = ['rect', 'circle', 'ellipse', 'polygon', 'polyline', 'path']
  .map((tag) => `${tag}:not(defs *, clipPath *, mask *, symbol *, pattern *)`)
  .join(', ');

/**
 * Parse an SVG string into intermediate cutout specs.
 *
 * @param svgString - Raw SVG file content
 * @returns Result with specs on success, SvgImportError on failure
 */
export function parseSvgString(svgString: string): Result<ParsedCutoutSpec[], SvgImportError> {
  const parser = new DOMParser();
  const doc = parser.parseFromString(svgString, 'image/svg+xml');

  const parseError = doc.querySelector('parsererror');
  if (parseError) {
    // oxlint-disable-next-line @typescript-eslint/no-unnecessary-condition -- textContent is `string | null`; err detail accepts `string | undefined`, so coalesce null → undefined
    return err({ code: 'SVG_PARSE_FAILED', detail: parseError.textContent ?? undefined });
  }

  const svgRoot = doc.querySelector('svg');
  if (!svgRoot) {
    return err({ code: 'SVG_UNSUPPORTED', detail: 'No <svg> root element found' });
  }

  const elements = svgRoot.querySelectorAll(GEOMETRIC_SELECTOR);

  if (elements.length === 0) {
    return err({ code: 'SVG_NO_SHAPES', detail: 'No geometric elements found' });
  }

  if (elements.length > MAX_SVG_SHAPES) {
    return err({
      code: 'SVG_SHAPE_LIMIT',
      detail: `Found ${elements.length} shapes, max is ${MAX_SVG_SHAPES}`,
    });
  }

  const { viewBox, hasExplicitViewBox } = parseViewBox(svgRoot);
  const userUnitToMm = hasExplicitViewBox ? resolveUserUnitToMm(svgRoot, viewBox) : 1;

  const specs: ParsedCutoutSpec[] = [];

  for (const el of elements) {
    try {
      const matrix = resolveTransformChain(el, svgRoot);
      const converted = convertElement(el, matrix, viewBox);
      if (converted) {
        const name = scanName(el);
        specs.push(...(name ? converted.map((spec) => ({ ...spec, name })) : converted));
      }
    } catch {
      // Skip individual elements that fail conversion
    }
  }

  if (specs.length === 0) {
    return err({ code: 'SVG_NO_SHAPES', detail: 'All shapes failed conversion' });
  }

  // Guard against multi-contour paths expanding beyond the element-count limit
  if (specs.length > MAX_SVG_SHAPES) {
    return err({
      code: 'SVG_SHAPE_LIMIT',
      detail: `Produced ${specs.length} cutouts, max is ${MAX_SVG_SHAPES}`,
    });
  }

  if (userUnitToMm !== 1) {
    return ok(specs.map((s) => scaleParsedSpec(s, userUnitToMm)));
  }

  return ok(specs);
}

const SCAN_NAME_MAX = 40;
// oxlint-disable-next-line no-control-regex -- a name is one line of plain text
const UNPRINTED = /[\x00-\x1F\x7F\u061C\u200B\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;

/** The name a scan wrote on a shape, as one short line. The file is not ours: a phone or a hand wrote it. */
function scanName(el: Element): string {
  const line = (el.getAttribute('data-scan-name') ?? '')
    .slice(0, SCAN_NAME_MAX * 8)
    .replace(UNPRINTED, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  // A cut between the two halves of a surrogate pair would leave half a character.
  return line.slice(0, SCAN_NAME_MAX).replace(/[\uD800-\uDBFF]$/, '');
}

function convertElement(el: Element, matrix: Matrix, viewBox: ViewBox): ParsedCutoutSpec[] | null {
  const tag = el.tagName.toLowerCase();

  switch (tag) {
    case 'rect':
      return wrapSingle(convertRect(el, matrix, viewBox));
    case 'circle':
      return wrapSingle(convertCircle(el, matrix, viewBox));
    case 'ellipse':
      return wrapSingle(convertEllipse(el, matrix, viewBox));
    case 'polygon':
    case 'polyline':
      return wrapSingle(convertPointsElement(el, matrix, viewBox));
    case 'path':
      return convertPath(el, matrix, viewBox);
    default:
      return null;
  }
}
