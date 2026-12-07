import type { AppVersion } from '@/agent/contract/edits';
import { err, ok } from '@/core/result';
import type { Result } from '@/core/result';
import { apiFetch } from '@/core/sync/apiFetch';
import { flushNow, getPendingEntries, onEngineEvent, pullServerChanges } from '@/core/sync/engine';

export interface KeptVersion extends AppVersion {
  /** The maker restored in the app, and no assistant wrote. */
  readonly byMaker: boolean;
}
export interface KeptVersions {
  readonly versions: readonly KeptVersion[];
  readonly keptDays: number;
}

export type RestoreRefusal =
  | 'same'
  | 'settings'
  | 'changed'
  | 'gone'
  | 'quota'
  | 'unsent'
  | 'failed';

const SYNC_KIND = { layout: 'layouts', design: 'designs' } as const;

export async function readVersions(): Promise<Result<KeptVersions, 'failed'>> {
  try {
    const res = await apiFetch('/api/oauth/versions');
    if (!res.ok) return err('failed');
    const body = (await res.json()) as { versions?: unknown; keptDays?: unknown };
    if (!Array.isArray(body.versions) || typeof body.keptDays !== 'number') return err('failed');
    // On first use, so the contract stays out of the chunk that holds the settings.
    const { MAKER_IN_APP, appVersion } = await import('@/agent/contract/edits');
    return ok({
      keptDays: body.keptDays,
      // One record that this build cannot read does not hide the others.
      versions: body.versions.flatMap((one) => {
        const parsed = appVersion.safeParse(one);
        return parsed.success ? [{ ...parsed.data, byMaker: parsed.data.by === MAKER_IN_APP }] : [];
      }),
    });
  } catch {
    return err('failed');
  }
}

export async function restoreVersion(
  version: Pick<AppVersion, 'id' | 'kind' | 'itemId'>
): Promise<Result<null, RestoreRefusal>> {
  const { id } = version;
  const kind = SYNC_KIND[version.kind];
  const mine = (one: { kind: string; id: string }): boolean =>
    one.kind === kind && one.id === version.itemId;
  try {
    // The server keeps a copy of the item as it has it. A change that waits on this
    // device goes there first, so the copy holds it and the restore is the later write.
    const refused: string[] = [];
    const off = onEngineEvent((event) => {
      if (event.type === 'sync-error' && mine(event)) refused.push(event.reason);
    });
    try {
      await flushNow();
    } finally {
      off();
    }
    // A change that did not reach the server is lost for good under a restore: the kept
    // copy does not hold it, and the pull puts the restored item over it. Such a change
    // waits in the outbox, or the server refused it and its entry is gone.
    if (refused.length > 0 || (await getPendingEntries()).some(mine)) return err('unsent');
    const res = await apiFetch('/api/oauth/versions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    });
    if (res.ok) {
      void pullServerChanges();
      return ok(null);
    }
    if (res.status === 404) return err('gone');
    if (res.status !== 409) return err('failed');
    const { reason, detail } = (await res.json()) as { reason?: unknown; detail?: unknown };
    if (detail === 'same' || detail === 'settings') return err(detail);
    return err(reason === 'changed' || reason === 'quota' ? reason : 'failed');
  } catch {
    return err('failed');
  }
}
