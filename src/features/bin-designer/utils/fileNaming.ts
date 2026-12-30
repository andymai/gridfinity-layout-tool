/**
 * File naming utilities for bin exports.
 *
 * Generates descriptive, compact, or custom file names from bin parameters
 * and optional design name.
 */

import type { PlacedBinExport } from '@/shared/utils/placedBinExport';
import type { BinParams, FileNameStyle, ExportFileNameConfig } from '../types';

/** Default export filename config */
export const DEFAULT_EXPORT_FILE_NAME_CONFIG: ExportFileNameConfig = {
  style: 'descriptive',
  customName: '',
  format: 'stl',
};

/** The names a design gets before anyone names it. */
export const DEFAULT_DESIGN_NAMES: ReadonlySet<string> = new Set(['Untitled Bin', 'Untitled']);

/** Characters not allowed in filenames (replaced with underscore) */
// oxlint-disable-next-line no-control-regex -- Intentionally matching control chars for filename sanitization
const UNSAFE_CHARS = /[<>:"/\\|?*\x00-\x1f]/g;

/**
 * Sanitizes a string for use in a filename.
 * Replaces unsafe characters and trims whitespace.
 */
export function sanitizeFileName(name: string): string {
  return name.replace(UNSAFE_CHARS, '_').trim();
}

/**
 * Determines the effective design name prefix.
 * Returns null if the design name is the default "Untitled Bin" or empty.
 */
function getEffectiveDesignName(designName: string | undefined): string | null {
  if (!designName || designName === 'Untitled Bin' || designName.trim() === '') {
    return null;
  }
  return sanitizeFileName(designName);
}

export type { FileNameStyle };

/**
 * Generates a file name from bin parameters, export format, and naming config.
 *
 * @example
 * // Descriptive (no design name): "gridfinity_2x3x6_magnets.stl"
 * generateFileName(params, 'stl', { style: 'descriptive', customName: '' })
 *
 * // Descriptive (with design name): "Screwdriver Bin_2x3x6_magnets.stl"
 * generateFileName(params, 'stl', { style: 'descriptive', customName: '' }, 'Screwdriver Bin')
 *
 * // Compact (no design name): "gf_2x3x6.stl"
 * generateFileName(params, 'stl', { style: 'compact', customName: '' })
 *
 * // Compact (with design name): "Screwdriver Bin_2x3x6.stl"
 * generateFileName(params, 'stl', { style: 'compact', customName: '' }, 'Screwdriver Bin')
 *
 * // Custom: "my-special-bin.stl"
 * generateFileName(params, 'stl', { style: 'custom', customName: 'my-special-bin' })
 */
export function generateFileName(
  params: BinParams,
  format: string,
  config: FileNameStyle | ExportFileNameConfig = 'descriptive',
  designName?: string
): string {
  const ext = format.toLowerCase();

  // Normalize legacy string-based style to config object
  const resolved =
    typeof config === 'string'
      ? { style: (config === 'custom' ? 'descriptive' : config) as FileNameStyle, customName: '' }
      : config;

  if (resolved.style === 'custom') {
    const sanitized = sanitizeFileName(resolved.customName);
    const name = !sanitized || /^_+$/.test(sanitized) ? 'gridfinity-bin' : sanitized;
    return `${name}.${ext}`;
  }

  const dims = formatDimensions(params);
  const effectiveName = getEffectiveDesignName(designName);

  if (resolved.style === 'compact') {
    const prefix = effectiveName ?? 'gf';
    return `${prefix}_${dims}.${ext}`;
  }

  // Descriptive style
  const prefix = effectiveName ?? 'gridfinity';
  const features = collectFeatures(params);
  const featureSuffix = features.length > 0 ? `_${features.join('_')}` : '';

  return `${prefix}_${dims}${featureSuffix}.${ext}`;
}

/**
 * Formats dimensions as WxDxH string.
 * Keeps two decimals: a height lands on 0.01 units, and two sizes need two names.
 */
function formatDimensions(params: BinParams): string {
  const w = formatNumber(params.width);
  const d = formatNumber(params.depth);
  const h = formatNumber(params.height);
  return `${w}x${d}x${h}`;
}

function formatNumber(n: number): string {
  return String(Math.round(n * 100) / 100);
}

/**
 * Collects active feature names for the descriptive filename.
 */
function collectFeatures(params: BinParams): string[] {
  const features: string[] = [];

  if (params.style !== 'standard') {
    features.push(params.style);
  }
  if (params.compartments.cols > 1 || params.compartments.rows > 1) {
    const count = new Set(params.compartments.cells).size;
    features.push(`${count}comp`);
  }
  if (params.label.enabled) {
    features.push('label');
  }
  if (params.base.style === 'magnet_and_screw') {
    features.push('magnets+screws');
  } else if (params.base.style === 'magnet') {
    features.push('magnets');
  } else if (params.base.style === 'screw') {
    features.push('screws');
  }

  return features;
}

/**
 * Names the file of a placed bin, which can differ from the file of its design.
 *
 * The caption sits in parentheses because a companion part is written as
 * `<body>_<part>` and no such suffix can end in one: a bin labelled "lid" stays
 * off the plain variant's lid file. `_pos` precedes the coordinates because the
 * name can already carry a `WxDxH` token. `layer` counts from the bottom, and
 * tells apart two bins that stand at one position.
 */
export function placedFileName(
  name: string,
  placed: Pick<PlacedBinExport, 'caption' | 'placeFits'>,
  at: { readonly x: number; readonly y: number; readonly layer?: number }
): string {
  const caption =
    placed.caption === null ? '' : ` (${sanitizeFileName(placed.caption).replace(/[()]/g, '')})`;
  const layer = at.layer !== undefined && at.layer > 1 ? `_layer${at.layer}` : '';
  const position =
    placed.placeFits.length > 0 ? `_pos${posToken(at.x)}-${posToken(at.y)}${layer}` : '';
  const dot = name.lastIndexOf('.');
  const [base, ext] = dot === -1 ? [name, ''] : [name.slice(0, dot), name.slice(dot)];
  return `${base}${caption}${position}${ext}`;
}

/** `2.5` becomes `2p5`: a literal dot would read as a file extension. */
function posToken(value: number): string {
  return String(value).replace('.', 'p');
}
