import { createBinFilesLink } from '../binFilesLink.js';
import type { BinFilesKind } from '../binFilesLink.js';
import type { BinFileFormat } from '../binFiles/index.js';
import { logger } from '../logger.js';

/**
 * A link from `/api/bin-files` for a design or layout file, or null while that
 * endpoint is off or the link cannot be stored. A tool then gives its app link only.
 */
export async function printFileLink(
  file: string,
  format: BinFileFormat,
  kind: BinFilesKind
): Promise<string | null> {
  if (process.env.BIN_FILES_ENABLED !== 'true') return null;
  try {
    return await createBinFilesLink(file, format, kind);
  } catch (error) {
    logger.warn('MCP print file link not made', {
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}
