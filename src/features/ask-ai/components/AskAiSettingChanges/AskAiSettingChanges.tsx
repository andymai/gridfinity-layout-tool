import { useId, useMemo } from 'react';
import type { ShowMe } from '@/agent/client/render';
import type { PreparedCall } from '@/agent/client/session';
import { Button } from '@/design-system';
import { useTranslation } from '@/i18n';
import { useLayoutStore } from '@/core/store';
import { useLinkedRiseKey } from '@/shared/hooks/useLinkedRiseKey';
import { shortNameList } from '@/shared/utils/stashedBins';
import { currentBaseplateChange, stashedByChange } from '../../utils/baseplateCalls';
import type { BaseplateCallData } from '../../utils/baseplateCalls';
import { findingRows } from '../../utils/findingRows';
import { baseplateRows } from '../../utils/settingRows';
import type { SettingRow, SettingRowGroup } from '../../utils/settingRows';

/** How a row points at its control in the tool on screen, as a label in an answer does. */
export interface ControlLinks {
  readonly showMe: ShowMe;
  readonly onShowMe: (label: string) => void;
}

function controlLabel(row: SettingRow, group: string, links: ControlLinks): string | undefined {
  const head = row.label.split(' › ')[0] ?? row.label;
  return [row.label, head, group].find((label) => links.showMe.showMe(label));
}

function RowText({ row }: { readonly row: SettingRow }) {
  const t = useTranslation();
  return (
    <>
      <span>{row.label}</span>
      <span className="text-content-tertiary">{row.from}</span>
      <span aria-hidden="true">→</span>
      <span className="sr-only">{t('askAi.setting.becomes')}</span>
      <span className="font-medium text-content">{row.to}</span>
    </>
  );
}

const ARROW = 'M5 11l6-6M6 5h5v5';

/**
 * Changed settings under the heading of their kind, each with its old and new
 * value. With links, a row whose control is on screen is a button to it.
 */
export function AskAiSettingGroups({
  groups,
  links,
}: {
  readonly groups: readonly SettingRowGroup[];
  readonly links?: ControlLinks;
}) {
  if (groups.length === 0) return null;
  return (
    <ul className="space-y-2.5">
      {groups.map(({ group, label, rows }) => (
        <li key={group} className="text-xs">
          <div className="mb-1 font-medium text-content">{label}</div>
          <ul className="space-y-0.5 text-content-secondary">
            {rows.map((row) => {
              const control = links && controlLabel(row, label, links);
              return (
                <li key={row.path}>
                  {links && control !== undefined ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      title={links.showMe.title}
                      onClick={() => links.onShowMe(control)}
                      className="group/row -mx-1 h-auto w-[calc(100%+0.5rem)] flex-wrap justify-start gap-x-1.5 rounded px-1 py-0 text-left text-xs font-normal whitespace-normal"
                    >
                      <RowText row={row} />
                      <svg
                        viewBox="0 0 16 16"
                        className="h-2.5 w-2.5 text-accent opacity-0 transition-opacity group-hover/row:opacity-100 group-focus-visible/row:opacity-100"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth={1.8}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d={ARROW} />
                      </svg>
                    </Button>
                  ) : (
                    <div className="flex flex-wrap gap-x-1.5">
                      <RowText row={row} />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </li>
      ))}
    </ul>
  );
}

function PlateFindings({ data }: { readonly data: BaseplateCallData | null }) {
  const t = useTranslation();
  const findings = useMemo(() => findingRows(data?.findings ?? [], t), [data, t]);
  const titleId = useId();
  if (data?.checksFailed === true) {
    return <p className="text-xs text-warning">{t('askAi.change.plateChecksFailed')}</p>;
  }
  if (data?.findings === undefined) return null;
  if (findings.length === 0) {
    return <p className="text-xs text-content-secondary">{t('askAi.change.plateChecksClean')}</p>;
  }
  return (
    <div className="text-xs">
      <div id={titleId} className="mb-1 font-medium text-content">
        {t('askAi.change.plateFindingsTitle')}
      </div>
      <ul aria-labelledby={titleId} className="space-y-0.5">
        {findings.map((row) => (
          <li key={row.key} className={row.problem ? 'text-error' : 'text-warning'}>
            {t(row.problem ? 'askAi.change.findingProblem' : 'askAi.change.findingWarning', {
              label: row.label,
            })}
            {row.added && <span className="font-medium"> · {t('askAi.change.findingAdded')}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * The settings that a proposed baseplate change moves, grouped by kind, each
 * with its old and new value, and what the checks find on the proposed plate.
 */
export function AskAiSettingChanges({
  call,
  previewing,
  behind = false,
  links,
}: {
  readonly call: PreparedCall;
  readonly previewing: boolean;
  /** The chat covers the baseplate. */
  readonly behind?: boolean;
  readonly links?: ControlLinks;
}) {
  const t = useTranslation();
  // The settings can change while the card waits, so the rows follow them, as Apply does.
  const live = useLayoutStore((s) => s.layout.baseplateParams);
  const drawer = useLayoutStore((s) => s.layout.drawer);
  const lowProfileBase = useLayoutStore((s) => s.layout.lowProfileBase);
  const bins = useLayoutStore((s) => s.layout.bins);
  // A linked design holds its bins' slant, and it can change with no change to the layout.
  const linkedDesigns = useLinkedRiseKey();
  const { now, groups, eachBin, stashed } = useMemo(() => {
    void live;
    void drawer;
    void lowProfileBase;
    void bins;
    void linkedDesigns;
    const current = currentBaseplateChange(call);
    const sent = (call.data as BaseplateCallData | null)?.changes ?? [];
    const changes = current?.kind === 'preview' ? current.changes : sent;
    return {
      now: current,
      groups: baseplateRows(changes, t),
      eachBin: changes.some((change) => change.path === 'lowProfileBase' && change.to === true),
      stashed: current === null ? [] : stashedByChange(call, current),
    };
  }, [call, live, drawer, lowProfileBase, bins, linkedDesigns, t]);
  return (
    <div className="space-y-2.5 border-t border-stroke-subtle px-3.5 py-3">
      <AskAiSettingGroups groups={groups} links={links} />
      {eachBin && (
        <p className="text-xs text-content-secondary">{t('baseplate.lowProfileBaseDetail')}</p>
      )}
      {stashed.length > 0 && (
        <p className="text-xs text-warning">
          {t('baseplate.centerGrid.stash', {
            count: stashed.length,
            names: shortNameList(stashed),
          })}
        </p>
      )}
      <PlateFindings data={call.data as BaseplateCallData | null} />
      {now?.kind === 'refused' && now.data.outcome === 'refused' && (
        <p className="text-xs text-warning" role="status">
          {t('askAi.change.refusedPlate', { reason: now.data.reason })}
        </p>
      )}
      {call.unavailable && (
        <p className="text-xs text-content-secondary">{t('askAi.change.unavailable')}</p>
      )}
      {previewing && !call.unavailable && (
        <p className="text-xs text-content-tertiary">
          {t(behind ? 'askAi.change.previewingBehind' : 'askAi.change.previewing')}
        </p>
      )}
    </div>
  );
}
