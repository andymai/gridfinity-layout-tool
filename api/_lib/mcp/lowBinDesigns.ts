import { designsOfLowBins, err, lowersBins, ok, storedDesignHeight } from '../agent/index.js';
import type { DesignHeights, DesignId, Result } from '../agent/index.js';
import { logger } from '../logger.js';
import { BLOB_READS_AT_ONCE } from './accountSource.js';
import type { AccountSource } from './accountSource.js';
import type { SaveError } from './accountStoreTypes.js';

const UNAVAILABLE: SaveError = {
  reason: 'unavailable',
  message: 'The account is not available at this time.',
};

export async function lowBinDesignHeights(
  source: Pick<AccountSource, 'design'>,
  userId: string,
  readLayout: () => ReturnType<AccountSource['layout']>,
  ops: Parameters<typeof lowersBins>[0]
): Promise<Result<DesignHeights, SaveError>> {
  const heights = new Map<DesignId, number>();
  if (!lowersBins(ops)) return ok(heights);
  try {
    const layout = await readLayout();
    if (layout === 'unavailable') return err(UNAVAILABLE);
    const ids = designsOfLowBins(layout, ops);
    for (let at = 0; at < ids.length; at += BLOB_READS_AT_ONCE) {
      const group = ids.slice(at, at + BLOB_READS_AT_ONCE);
      const read = await Promise.all(group.map((id) => source.design(userId, id)));
      for (const [index, design] of read.entries()) {
        if (design === 'unavailable') return err(UNAVAILABLE);
        const height = storedDesignHeight(design?.design);
        if (height !== undefined) heights.set(group[index], height);
      }
    }
    return ok(heights);
  } catch (error) {
    logger.error('MCP linked design read failed', {
      error: error instanceof Error ? error.message : String(error),
    });
    return err(UNAVAILABLE);
  }
}
