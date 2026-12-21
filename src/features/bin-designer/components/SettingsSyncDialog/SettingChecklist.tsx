import { SegmentedControl, cn } from '@/design-system';
import { useTranslation } from '@/i18n';
import type { BinParams } from '@/features/bin-designer/types';
import { SYNC_SETTINGS } from '@/features/bin-designer/utils/settingsSync';
import type { SyncSettingId } from '@/features/bin-designer/utils/settingsSync';
import { DESIGNER_PANEL_GROUPS } from '@/shared/utils/designerPanelGroup';
import { TickRow } from './TickRow';
import { settingValue } from './settingValue';

const ALL: readonly SyncSettingId[] = SYNC_SETTINGS.map((setting) => setting.id);
const GROUPS = DESIGNER_PANEL_GROUPS.map((group) => ({
  group,
  settings: SYNC_SETTINGS.filter((setting) => setting.group === group),
}));

type Preset = 'changed' | 'all' | 'none' | 'custom';

function presetOf(
  ticked: ReadonlySet<SyncSettingId>,
  startsTicked: readonly SyncSettingId[]
): Preset {
  if (ticked.size === 0) return 'none';
  if (ticked.size === ALL.length) return 'all';
  const same = ticked.size === startsTicked.length && startsTicked.every((id) => ticked.has(id));
  return same ? 'changed' : 'custom';
}

interface TickPresetsProps {
  readonly startsTicked: readonly SyncSettingId[];
  readonly ticked: ReadonlySet<SyncSettingId>;
  readonly onChange: (ticked: ReadonlySet<SyncSettingId>) => void;
}

/** Ticks a whole set at once. No preset is lit after the reader ticks by hand. */
export function TickPresets({ startsTicked, ticked, onChange }: TickPresetsProps) {
  const t = useTranslation();
  return (
    <SegmentedControl<Preset>
      size="sm"
      aria-label={t('settings.title')}
      value={presetOf(ticked, startsTicked)}
      onChange={(preset) =>
        onChange(new Set(preset === 'all' ? ALL : preset === 'changed' ? startsTicked : []))
      }
      options={[
        {
          value: 'changed',
          label: t('binDesigner.settingsSync.tickChanged'),
          title: t('binDesigner.settingsSync.tickHint'),
        },
        { value: 'all', label: t('binDesigner.settingsSync.tickAll') },
        { value: 'none', label: t('binDesigner.settingsSync.tickNone') },
      ]}
    />
  );
}

interface SettingChecklistProps {
  readonly source: BinParams;
  readonly ticked: ReadonlySet<SyncSettingId>;
  readonly onChange: (ticked: ReadonlySet<SyncSettingId>) => void;
}

/** The settings to copy, grouped as the designer panel, each with what the source bin holds. */
export function SettingChecklist({ source, ticked, onChange }: SettingChecklistProps) {
  const t = useTranslation();
  const setTicked = (ids: readonly SyncSettingId[], on: boolean): void => {
    const next = new Set(ticked);
    for (const id of ids) {
      if (on) next.add(id);
      else next.delete(id);
    }
    onChange(next);
  };

  return (
    <div className="gap-x-6 p-2 md:px-4 lg:columns-2">
      {GROUPS.map(({ group, settings }) => {
        const ids = settings.map((setting) => setting.id);
        const count = ids.filter((id) => ticked.has(id)).length;
        const title = t(`binDesigner.group.${group}`);
        return (
          <section key={group} aria-label={title} className="break-inside-avoid pb-3">
            <TickRow
              label={title}
              checked={count === ids.length ? true : count > 0 ? 'mixed' : false}
              onToggle={() => setTicked(ids, count < ids.length)}
              className="h-8 pointer-coarse:h-11"
            >
              <span className="flex-1 text-xs font-semibold text-content">{title}</span>
              {count > 0 && (
                <span className="text-micro tabular-nums text-content-tertiary">
                  {count}/{ids.length}
                </span>
              )}
            </TickRow>
            {settings.map((setting) => {
              const on = ticked.has(setting.id);
              const label = t(setting.labelKey);
              const value = settingValue(setting, source, t);
              return (
                <TickRow
                  key={setting.id}
                  label={value === undefined ? label : `${label}, ${value}`}
                  checked={on}
                  onToggle={() => setTicked([setting.id], !on)}
                  className="h-7 pointer-coarse:h-11"
                >
                  <span
                    className={cn(
                      'min-w-0 flex-1 truncate text-xs',
                      on ? 'text-content' : 'text-content-secondary'
                    )}
                  >
                    {label}
                  </span>
                  <span
                    className={cn(
                      'flex-shrink-0 text-xs tabular-nums',
                      on ? 'text-content' : 'text-content-tertiary'
                    )}
                  >
                    {value}
                  </span>
                </TickRow>
              );
            })}
          </section>
        );
      })}
    </div>
  );
}
