import { useState } from 'react';
import type { ReactNode } from 'react';
import { AlertTriangleIcon, Button, SearchInput, cn } from '@/design-system';
import { useTranslation } from '@/i18n';
import { BinDesignThumbnail } from '@/features/bin-designer/components/BinDesignThumbnail';
import { SYNC_SETTINGS } from '@/features/bin-designer/utils/settingsSync';
import type { SyncResult, SyncSettingId } from '@/features/bin-designer/utils/settingsSync';
import { applyOverrides } from '@/shared/utils/applyOverrides';
import { sameJson } from '@/shared/utils/stableJson';
import { PaneBar } from './PaneBar';
import { TickRow } from './TickRow';
import type { SyncBin } from './useSyncBins';

/** Fewer designs than this fit on the screen without a search field. */
const SEARCH_FROM = 9;

const LABEL_KEY = new Map<SyncSettingId, string>(
  SYNC_SETTINGS.map((setting) => [setting.id, setting.labelKey])
);

/** Whether the copy to a parent reaches its variant, whose own overrides keep their values. */
function reachesVariant(variant: SyncBin, parent: SyncBin, result: SyncResult): boolean {
  if (result.changed.length === 0) return false;
  const overrides = variant.saved?.overrides;
  return !sameJson(
    applyOverrides(parent.params, overrides).params,
    applyOverrides(result.params, overrides).params
  );
}

function Skipped({ result }: { readonly result: SyncResult }) {
  const t = useTranslation();
  return (
    <ul className="mt-1 flex flex-col gap-0.5">
      {result.skipped.map(({ setting, reason }) => (
        <li
          key={setting}
          className="flex gap-1.5 text-xs text-content-secondary opacity-100 transition-opacity duration-(--motion-medium) starting:opacity-0"
        >
          <AlertTriangleIcon size="xs" className="mt-0.5 flex-shrink-0 text-warning" />
          <span>
            {t('binDesigner.settingsSync.skips', {
              setting: t(LABEL_KEY.get(setting) ?? setting),
              reason,
            })}
          </span>
        </li>
      ))}
    </ul>
  );
}

interface TargetFaceProps {
  readonly bin: SyncBin;
  /** Follows the size on the second line, which is always there, so a tick moves no row. */
  readonly note?: string;
  readonly detailId?: string;
  readonly small?: boolean;
  readonly children?: ReactNode;
}

function TargetFace({ bin, note, detailId, small = false, children }: TargetFaceProps) {
  const { width, depth, height } = bin.params;
  return (
    <>
      <span
        className={cn(
          'flex flex-shrink-0 items-center justify-center self-start overflow-hidden rounded-md bg-surface-elevated',
          small ? 'h-7 w-7' : 'h-9 w-9'
        )}
      >
        {bin.saved?.thumbnail ? (
          <img
            src={bin.saved.thumbnail}
            alt=""
            className="h-full w-full object-cover"
            draggable={false}
          />
        ) : (
          <BinDesignThumbnail params={bin.params} size={small ? 20 : 26} />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <p className={cn('truncate font-medium text-content', small ? 'text-xs' : 'text-sm')}>
          {bin.name}
        </p>
        <div id={detailId}>
          <p className="truncate text-xs tabular-nums text-content-tertiary">
            {width}×{depth}×{height}u{note && ` · ${note}`}
          </p>
          {children}
        </div>
      </div>
    </>
  );
}

function familyOrder(bins: readonly SyncBin[]): SyncBin[] {
  return bins
    .filter((bin) => bin.parent === undefined)
    .flatMap((bin) => [bin, ...bins.filter((other) => other.parent?.id === bin.id)]);
}

interface SyncTargetListProps {
  readonly bins: readonly SyncBin[];
  /** Null until the maker picks the design to copy from. */
  readonly sourceId: string | null;
  readonly selected: ReadonlySet<string>;
  /** The selected designs that can take a copy: the ticked rows. */
  readonly targetIds: ReadonlySet<string>;
  readonly results: ReadonlyMap<string, SyncResult>;
  readonly onChange: (selected: ReadonlySet<string>) => void;
}

/** The designs to change. A linked variant shows its parent instead of a tick box. */
export function SyncTargetList({
  bins,
  sourceId,
  selected,
  targetIds,
  results,
  onChange,
}: SyncTargetListProps) {
  const t = useTranslation();
  const [query, setQuery] = useState('');
  const others = familyOrder(bins).filter((bin) => bin.id !== sourceId);
  const wanted = query.trim().toLowerCase();
  const shown = others.filter((bin) => bin.name.toLowerCase().includes(wanted));
  const free = shown.filter((bin) => bin.parent === undefined);
  const allOn = free.length > 0 && free.every((bin) => targetIds.has(bin.id));

  const setAll = (on: boolean): void => {
    const next = new Set(selected);
    for (const { id } of free) {
      if (on) next.add(id);
      else next.delete(id);
    }
    onChange(next);
  };
  const toggle = (id: string): void => {
    const next = new Set(selected);
    if (!next.delete(id)) next.add(id);
    onChange(next);
  };

  return (
    <>
      <PaneBar>
        <h3 className="text-xs font-medium text-content-secondary">
          {t('binDesigner.settingsSync.to')}
        </h3>
        {(others.length >= SEARCH_FROM || query !== '') && (
          <div className="min-w-0 flex-1">
            <SearchInput
              size="sm"
              fullWidth
              value={query}
              onValueChange={setQuery}
              placeholder={t('binDesigner.searchDesigns')}
              aria-label={t('binDesigner.searchDesignsAriaLabel')}
              clearLabel={t('binDesigner.clearSearch')}
            />
          </div>
        )}
        {free.length > 0 && (
          <Button variant="ghost" size="sm" className="ml-auto" onClick={() => setAll(!allOn)}>
            {t(allOn ? 'common.clear' : 'binDesigner.bulk.selectAll')}
          </Button>
        )}
      </PaneBar>
      <ul className="flex flex-col gap-px p-2 md:px-4">
        {shown.map((bin) => {
          const { parent } = bin;
          if (parent !== undefined) {
            const parentResult = results.get(parent.id);
            const parentBin = bins.find((other) => other.id === parent.id);
            const together =
              parentResult !== undefined &&
              parentBin !== undefined &&
              reachesVariant(bin, parentBin, parentResult);
            return (
              <li
                key={bin.id}
                className="ml-[15px] flex items-center gap-2.5 border-l border-stroke-subtle py-1.5 pl-[17px] pr-2"
              >
                <TargetFace
                  bin={bin}
                  small
                  note={t(
                    together
                      ? 'binDesigner.settingsSync.changesWith'
                      : 'binDesigner.settingsSync.follows',
                    { name: parent.name }
                  )}
                />
                {!targetIds.has(parent.id) && parent.id !== sourceId && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="flex-shrink-0"
                    onClick={() => toggle(parent.id)}
                  >
                    {t('binDesigner.settingsSync.addParent')}
                  </Button>
                )}
              </li>
            );
          }
          const result = results.get(bin.id);
          const changes = result?.changed.length ?? 0;
          return (
            <li key={bin.id}>
              <TickRow
                label={bin.name}
                describedBy={`settings-sync-result-${bin.id}`}
                checked={targetIds.has(bin.id)}
                onToggle={() => toggle(bin.id)}
                className="items-start py-1.5"
                boxClassName="h-9"
              >
                <TargetFace
                  bin={bin}
                  detailId={`settings-sync-result-${bin.id}`}
                  note={
                    result &&
                    (changes > 0
                      ? t('binDesigner.settingsSync.changes', { count: changes })
                      : t('binDesigner.settingsSync.noChange'))
                  }
                >
                  {result && result.skipped.length > 0 && <Skipped result={result} />}
                </TargetFace>
              </TickRow>
            </li>
          );
        })}
      </ul>
      {shown.length === 0 && (
        <p className="px-4 py-10 text-center text-xs text-content-tertiary">
          {t('binDesigner.settingsSync.noOthers')}
        </p>
      )}
    </>
  );
}
