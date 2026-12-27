import { rmSync } from 'node:fs';

/**
 * Vitest global setup of the profile config. It runs before the test files load,
 * so a `geometrySnapshot` run that dies, even on an import, cannot leave the file
 * of an older run, which would then compare as the geometry of the new code.
 */
export default function removeOlderSnapshot(): void {
  const out = process.env['GEOM_OUT'];
  if (out) rmSync(out, { force: true });
}
