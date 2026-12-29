import { designsOfLowBins, lowersBins, storedDesignHeight } from '../agent/index.js';
import { logger } from '../logger.js';
import { BLOB_READS_AT_ONCE } from './accountSource.js';
import type { AccountSource } from './accountSource.js';

type Ops = Parameters<typeof lowersBins>[0];

export async function lowBinDesignHeights(
  source: Pick<AccountSource, 'design'>,
  userId: string,
  readLayout: () => ReturnType<AccountSource['layout']>,
  ops: Ops
): Promise<ReadonlyMap<string, number> | 'unavailable'> {
  const heights = new Map<string, number>();
  if (!lowersBins(ops)) return heights;
  try {
    const layout = await readLayout();
    if (layout === 'unavailable') return layout;
    const ids = designsOfLowBins(layout, ops);
    for (let at = 0; at < ids.length; at += BLOB_READS_AT_ONCE) {
      const group = ids.slice(at, at + BLOB_READS_AT_ONCE);
      const read = await Promise.all(group.map((id) => source.design(userId, id)));
      for (const [index, design] of read.entries()) {
        if (design === 'unavailable') return design;
        const height = storedDesignHeight(design?.design);
        if (height !== undefined) heights.set(group[index], height);
      }
    }
    return heights;
  } catch (error) {
    logger.error('MCP linked design read failed', {
      error: error instanceof Error ? error.message : String(error),
    });
    return 'unavailable';
  }
}
