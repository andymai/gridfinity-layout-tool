/**
 * A type measurer over the real bundled faces, for main-thread code that plans
 * text without the kernel. Reads them with the parser that the app's font
 * registry uses, so a test measures what the page measures.
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parse } from 'opentype.js';
import { TEXT_FONT_FILES } from '@/shared/fonts/fontFiles';
import { createTypeMeasurer } from '@/shared/utils/typePlan';
import type { TypeMeasurer } from '@/shared/utils/typePlan';
import type { TextFontFamily } from '@/shared/types/bin';

const FONT_DIR = resolve(import.meta.dirname, '..', 'shared', 'fonts', 'assets');

export function readTestFont(family: TextFontFamily): ArrayBuffer {
  const { buffer, byteOffset, byteLength } = readFileSync(
    resolve(FONT_DIR, TEXT_FONT_FILES[family])
  );
  return buffer.slice(byteOffset, byteOffset + byteLength);
}

export function loadTestTypeMeasurer(families: readonly TextFontFamily[]): TypeMeasurer {
  const fonts = new Map(families.map((family) => [family, parse(readTestFont(family))]));
  return createTypeMeasurer((family) => fonts.get(family));
}
