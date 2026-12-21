import { beforeEach, describe, expect, it } from 'vitest';
import { useToastStore } from '@/core/store/toast';
import { designId } from '@/core/types';
import type { TFunction } from '@/i18n';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import type { SyncWriteOutcome } from '@/features/bin-designer/utils/settingsSyncWrite';
import { reportSettingsSync } from './reportSettingsSync';

const t: TFunction = (key, vars) => `${key} ${JSON.stringify(vars ?? {})}`;

const outcome = (evicted: SyncWriteOutcome['evicted']): SyncWriteOutcome => ({
  synced: ['a', 'b', 'c'].map((id) => ({
    id: designId(id),
    name: id,
    before: DEFAULT_BIN_PARAMS,
    after: DEFAULT_BIN_PARAMS,
    versionId: `v-${id}`,
  })),
  skipped: [],
  failed: ['Clips'],
  evicted,
});

describe('reportSettingsSync', () => {
  beforeEach(() => useToastStore.setState({ toasts: [] }));

  it('keeps the Undo when full histories make room in several designs', () => {
    reportSettingsSync(
      outcome([
        { name: 'Mine 0', origin: 'manual' },
        { name: 'Mine 1', origin: 'manual' },
        { name: 'Before copied settings', origin: 'pre-restore' },
      ]),
      new Map(),
      t
    );
    const { toasts } = useToastStore.getState();
    expect(toasts.map((toast) => toast.message)).toEqual([
      'binDesigner.settingsSync.failed {"names":"Clips"}',
      'binDesigner.settingsSync.evicted {"count":3}',
      'binDesigner.settingsSync.copied {"count":3}',
    ]);
    expect(toasts[2]?.action?.label).toBe('common.undo {}');
  });

  it('names the one version that made room', () => {
    reportSettingsSync(
      outcome([{ name: 'Before copied settings', origin: 'pre-restore' }]),
      new Map(),
      t
    );
    expect(useToastStore.getState().toasts[1]?.message).toBe(
      'binDesigner.versions.evictedAutomatic {"name":"Before copied settings"}'
    );
  });

  it('names the settings that a design refused after the preview, with the failed designs', () => {
    const scoop = { setting: 'scoop', reason: 'Too shallow' } as const;
    const magnets = { setting: 'magnets', reason: 'Flat base' } as const;
    reportSettingsSync(
      {
        ...outcome([{ name: 'Mine 0', origin: 'manual' }]),
        skipped: [
          { id: designId('a'), name: 'a', settings: [magnets] },
          { id: designId('b'), name: 'b', settings: [magnets, scoop] },
        ],
      },
      new Map([
        ['a', { skipped: [magnets] }],
        ['b', { skipped: [magnets] }],
      ]),
      t
    );
    const { toasts } = useToastStore.getState();
    expect(toasts).toHaveLength(3);
    expect(toasts[0]?.type).toBe('error');
    expect(toasts[0]?.message.split('\n')).toEqual([
      'binDesigner.settingsSync.failed {"names":"Clips"}',
      'binDesigner.settingsSync.lateSkips {"name":"b","skips":"binDesigner.settingsSync.skips {\\"setting\\":\\"binDesigner.fingerScoop {}\\",\\"reason\\":\\"Too shallow\\"}"}',
    ]);
    expect(toasts[2]?.action?.label).toBe('common.undo {}');
  });

  it('says so when no design changed', () => {
    reportSettingsSync({ synced: [], skipped: [], failed: [], evicted: [] }, new Map(), t);
    expect(useToastStore.getState().toasts.map((toast) => toast.message)).toEqual([
      'binDesigner.settingsSync.nothing {}',
    ]);
  });
});
