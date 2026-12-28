import { vi } from 'vitest';
import { err, ok, storageNotFound, storageUnavailable } from '@/core/result';
import type { Result, StorageError } from '@/core/result';
import type {
  DesignStorePort,
  DesignSummary,
  PreparedBinParams,
} from '@/core/storage/designStorePort';

/**
 * `DesignStorePort.prepareBinParams` for a fake port: objects pass as they are,
 * anything else is refused, as the real adapter refuses it.
 */
export async function prepareBinParamsAsIs(params: unknown): Promise<PreparedBinParams | null> {
  if (typeof params !== 'object' || params === null || Array.isArray(params)) return null;
  return { params };
}

/** `DesignStorePort.listDesignSummaries` for a fake port with no saved designs. */
export async function listNoDesignSummaries(): Promise<Result<DesignSummary[], StorageError>> {
  return ok([]);
}

/** A fake port that loads the check of a design on the second try, as after a lost connection. */
export function portWithLateCheck() {
  return {
    loadDesign: vi.fn<DesignStorePort['loadDesign']>(async (id) => err(storageNotFound(id))),
    saveDesign: vi.fn<DesignStorePort['saveDesign']>(async (design) => ok(design as never)),
    prepareBinParams: prepareBinParamsAsIs,
    loadBinParamsCheck: vi
      .fn(async (): Promise<Result<void, StorageError>> => ok(undefined))
      .mockResolvedValueOnce(err(storageUnavailable('indexedDB'))),
    listDesignSummaries: listNoDesignSummaries,
  };
}
