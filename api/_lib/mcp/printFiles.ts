import { createBinFilesLink } from '../binFilesLink.js';
import type { BinFileFormat } from '../binFiles/index.js';
import { logger } from '../logger.js';

/**
 * A link from `/api/bin-files` for a design file, or null while that endpoint
 * is off or the link cannot be stored. A tool then gives the export dialog only.
 */
export async function printFileLink(
  designFile: string,
  format: BinFileFormat
): Promise<string | null> {
  if (process.env.BIN_FILES_ENABLED !== 'true') return null;
  try {
    return await createBinFilesLink(designFile, format);
  } catch (error) {
    logger.warn('MCP print file link not made', {
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}
