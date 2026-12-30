/**
 * Register the bundled faces a generator test needs.
 *
 * Centralised because the set is not obvious from any one test: the design
 * DEFAULTS now use `atkinson-bold`, so a test that only loads the regular cut
 * silently produces no text at all rather than failing loudly, and through-cut
 * silently swaps to the stencil whatever the pick. Loading the three faces a
 * default design can reach keeps that failure mode out of every suite.
 */

import { readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { loadFont } from 'brepjs';
import { isErr } from '@/core/result';
import { TEXT_FONT_FILES } from '@/shared/fonts/fontFiles';

/** Faces a design using the shipped defaults can reach. */
export const DEFAULT_TEST_FONTS = ['atkinson', 'atkinson-bold', 'allerta-stencil'] as const;

export async function loadTestFonts(
  families: readonly string[] = DEFAULT_TEST_FONTS
): Promise<void> {
  for (const family of families) {
    const file = (TEXT_FONT_FILES as Record<string, string | undefined>)[family];
    if (!file) throw new Error(`No bundled file for font family "${family}"`);
    const name = basename(file, '.ttf');
    // Keep `.ttf` in this call. scripts/core-reach.ts needs it to see that this reads only fonts.
    const buffer = readFileSync(resolve(import.meta.dirname, `../shared/fonts/assets/${name}.ttf`));
    const result = await loadFont(
      buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength),
      family
    );
    if (isErr(result)) throw new Error(`Font load failed for ${family}: ${result.error.message}`);
  }
}
