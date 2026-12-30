import { useId, useMemo } from 'react';
import type { ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { PreparedCall } from '@/agent/client/session';
import { proposeChangesInput } from '@/agent/contract';
import type { ChangeChecks } from '@/agent/contract';
import { useLayoutStore, useSelectionStore } from '@/core/store';
import type { Layout } from '@/core/types';
import { cn } from '@/design-system';
import { useLocale, useTranslation } from '@/i18n';
import { useLinkedDesignKinds } from '@/shared/hooks/useLinkedDesignKinds';
import { useLinkedDesignsKeptWhole } from '@/shared/hooks/useLinkedDesignsKeptWhole';
import type { TFunction } from '@/i18n';
import { changeGroups } from '../../utils/changeGroups';
import type { ChangeGroup } from '../../utils/changeGroups';
import {
  frameChanges,
  gridReach,
  halfUnitTitles,
  placeChanges,
  previewChanges,
} from '@/features/ask-ai/utils/changePreview';
import type { ChangePreview, GridReach, PlaceChanges } from '@/features/ask-ai/utils/changePreview';
import { unitList } from '../../utils/listFormat';
import { cardLayout, runChangeCheck } from '../../utils/browserCalls';
import type { ChangeCallData } from '../../utils/browserCalls';
import { findingRows } from '../../utils/findingRows';
import { AskAiDrawerMap } from '../AskAiDrawerMap';
import { AskAiGlyph } from '../AskAiGlyph';

const KIND_GLYPHS: Record<ChangeGroup['kind'], { paths: string[]; tone: string }> = {
  add: { paths: ['M8 3v10M3 8h10'], tone: 'bg-success-muted text-success' },
  category: { paths: ['M8 3v10M3 8h10'], tone: 'bg-success-muted text-success' },
  layer: { paths: ['M8 3v10M3 8h10'], tone: 'bg-success-muted text-success' },
  grid: {
    paths: ['M3 3h10v10H3zM3 8h10M8 3v10'],
    tone: 'bg-surface-elevated text-content-secondary',
  },
  shape: {
    paths: ['M3 13V3h5v4h5v6z'],
    tone: 'bg-surface-elevated text-content-secondary',
  },
  lowProfile: {
    paths: ['M3 11h10M5 8h6'],
    tone: 'bg-surface-elevated text-content-secondary',
  },
  printBed: {
    paths: ['M3 5h10v6H3zM5 11v2M11 11v2'],
    tone: 'bg-surface-elevated text-content-secondary',
  },
  move: {
    paths: ['M3 8h10M9.5 4.5L13 8l-3.5 3.5'],
    tone: 'bg-surface-elevated text-content-secondary',
  },
  update: {
    paths: ['M10.5 2.8l2.7 2.7-7.4 7.4H3.1v-2.7z'],
    tone: 'bg-surface-elevated text-content-secondary',
  },
  stash: {
    paths: ['M3 6.5h10v6.5H3zM5.5 2.5h5L13 6.5H3z'],
    tone: 'bg-surface-elevated text-content-secondary',
  },
  delete: { paths: ['M3 8h10'], tone: 'bg-error-muted text-error' },
};

const PREVIEWING = {
  open: 'askAi.change.previewingLayout',
  layers: 'askAi.change.previewingLayers',
  newLayer: 'askAi.change.previewingNewLayer',
} as const satisfies Record<GridReach, string>;

function besideLine(
  changes: PlaceChanges,
  before: Layout,
  activeLayerId: string,
  t: TFunction
): string | null {
  if (changes.bins.length + changes.leaving.length === 0) return null;
  return t(PREVIEWING[gridReach(changes, before, activeLayerId)]);
}

function behindLine(
  changes: PlaceChanges,
  before: Layout,
  after: Layout,
  activeLayerId: string,
  t: TFunction
): string | null {
  const live = new Set<string>(before.layers.map((layer) => layer.id));
  const visible = { ...changes, bins: changes.bins.filter((bin) => live.has(bin.layerId)) };
  const { resized, reshaped } = frameChanges(before, after);
  const lines: string[] = [];
  if (resized || reshaped || visible.bins.length + visible.leaving.length > 0) {
    const layers = gridReach(visible, before, activeLayerId) === 'layers';
    lines.push(t(layers ? 'askAi.change.closeToSeeLayers' : 'askAi.change.closeToSee'));
  }
  if (visible.bins.length < changes.bins.length) {
    lines.push(t('askAi.change.newLayerAfterApply'));
  }
  return lines.length > 0 ? lines.join(' ') : null;
}

function GroupRow({
  group,
  t,
  list,
}: {
  readonly group: ChangeGroup;
  readonly t: TFunction;
  readonly list: Intl.ListFormat;
}) {
  const glyph = KIND_GLYPHS[group.kind];
  let heading: ReactNode;
  let detail: ReactNode = null;
  switch (group.kind) {
    case 'add':
      heading = (
        <>
          <strong className="font-semibold text-content">
            {t('askAi.plan.bins', { count: group.count })}
          </strong>{' '}
          <span className="text-content-secondary tabular-nums">{group.size}</span>
          {group.details.length > 0 && (
            <span className="text-content-secondary"> · {list.format(group.details)}</span>
          )}
        </>
      );
      detail =
        group.names.length > 0 || group.contents.length > 0 ? (
          <>
            {group.names.length > 0 && <div>{list.format(group.names)}</div>}
            {group.contents.length > 0 && (
              <ul>
                {group.contents.map((bin, i) => (
                  <li key={i}>
                    {t('askAi.change.group.changedBin', { name: bin.name, values: bin.holds })}
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : null;
      break;
    case 'category':
      heading = (
        <>
          <strong className="font-semibold text-content">
            {t('askAi.change.group.categories', { count: group.count })}
          </strong>{' '}
          {group.categories.map((category) => (
            <span
              key={category.name}
              className="mr-2 inline-flex items-center gap-1.5 text-content-secondary"
            >
              {category.color && (
                <span
                  aria-hidden="true"
                  className="h-2.5 w-2.5 rounded-[3px]"
                  style={{ backgroundColor: category.color }}
                />
              )}
              {category.name}
            </span>
          ))}
        </>
      );
      break;
    case 'layer':
      heading = (
        <strong className="font-semibold text-content">
          {t('askAi.change.group.layers', { count: group.count })}
        </strong>
      );
      break;
    case 'grid': {
      const { from, to, shift, halfUnits } = group;
      heading = (
        <>
          {from !== undefined && to !== undefined && (
            <div>
              <strong className="font-semibold text-content">{t('askAi.change.group.grid')}</strong>{' '}
              <span className="font-mono text-xs text-content-secondary">
                {t('askAi.change.group.gridSize', {
                  fromWidth: String(from.width),
                  fromDepth: String(from.depth),
                  width: String(to.width),
                  depth: String(to.depth),
                })}
              </span>
            </div>
          )}
          {shift !== undefined && (
            <>
              <div>
                <strong className="font-semibold text-content">
                  {t('askAi.change.group.gridShift', {
                    axis: t('drawerShape.gridAlignment.shiftX'),
                    value: String(shift.x),
                  })}
                </strong>
              </div>
              <div>
                <strong className="font-semibold text-content">
                  {t('askAi.change.group.gridShift', {
                    axis: t('drawerShape.gridAlignment.shiftY'),
                    value: String(shift.y),
                  })}
                </strong>
              </div>
            </>
          )}
          {halfUnits !== undefined &&
            halfUnitTitles(halfUnits, t).map((title) => (
              <div key={title}>
                <strong className="font-semibold text-content">{title}</strong>
              </div>
            ))}
        </>
      );
      break;
    }
    case 'shape':
      heading = (
        <>
          <strong className="font-semibold text-content">{t('drawerShape.toggle')}</strong>{' '}
          <span className="font-mono text-xs text-content-secondary">{group.value}</span>
        </>
      );
      detail =
        group.measured === undefined
          ? null
          : t('askAi.change.group.measured', {
              width: String(group.measured.width),
              depth: String(group.measured.depth),
            });
      break;
    case 'printBed':
      heading = (
        <>
          <strong className="font-semibold text-content">{t('sidebar.printBed')}</strong>{' '}
          <span className="font-mono text-xs text-content-secondary">
            {group.width} × {group.depth} mm
          </span>
        </>
      );
      break;
    case 'lowProfile':
      heading = (
        <>
          <strong className="font-semibold text-content">{t('baseplate.lowProfileBase')}</strong>{' '}
          <span className="text-content-secondary">
            {t(group.enabled ? 'askAi.setting.on' : 'askAi.setting.off')}
          </span>
        </>
      );
      detail = group.enabled ? t('baseplate.lowProfileBaseDetail') : null;
      break;
    case 'update':
      heading = (
        <strong className="font-semibold text-content">
          {t('askAi.change.group.changed', { count: group.count })}
        </strong>
      );
      detail = (
        <ul>
          {group.items.map((item, i) => (
            <li key={i}>
              {t('askAi.change.group.changedBin', { name: item.name, values: item.values })}
            </li>
          ))}
        </ul>
      );
      break;
    case 'move':
      heading = (
        <>
          <strong className="font-semibold text-content">
            {t('askAi.change.group.moved', { count: group.count })}
          </strong>
          {group.details.length > 0 && (
            <span className="text-content-secondary"> · {list.format(group.details)}</span>
          )}
        </>
      );
      detail = group.names.length > 0 ? list.format(group.names) : null;
      break;
    case 'stash':
    case 'delete': {
      const key =
        group.kind === 'stash' ? 'askAi.change.group.stashed' : 'askAi.change.group.deleted';
      heading = (
        <strong className="font-semibold text-content">{t(key, { count: group.count })}</strong>
      );
      detail = group.names.length > 0 ? list.format(group.names) : null;
      break;
    }
    default: {
      const _exhaustive: never = group;
      return _exhaustive;
    }
  }
  return (
    <li className="flex items-start gap-2.5 text-sm leading-5 text-content">
      <span
        className={cn(
          'mt-0 inline-flex h-5 w-5 flex-none items-center justify-center rounded-[5px]',
          glyph.tone
        )}
      >
        <AskAiGlyph paths={glyph.paths} />
      </span>
      <div className="min-w-0">
        <div>{heading}</div>
        {detail && <div className="text-content-secondary">{detail}</div>}
      </div>
    </li>
  );
}

interface AskAiLayoutChangesProps {
  readonly call: PreparedCall;
  readonly previewing: boolean;
  readonly behind?: boolean;
}

/** A proposed layout change: the map of the layout after it, and the change set grouped by kind. */
export function AskAiLayoutChanges({ call, previewing, behind = false }: AskAiLayoutChangesProps) {
  const t = useTranslation();
  const { locale } = useLocale();
  const { activeLayoutId, layout } = useLayoutStore(
    useShallow((s) => ({ activeLayoutId: s.activeLayoutId, layout: s.layout }))
  );
  const data = call.data as ChangeCallData | null;
  const input = data?.input;
  const designs = data?.designs;
  // cardLayout reads the stores, so the layout and its id are here to run it again on each change.
  const open = useMemo(() => {
    if (!call.unavailable) return cardLayout(data);
    return activeLayoutId === null ? null : { id: activeLayoutId, layout };
  }, [call.unavailable, data, activeLayoutId, layout]);
  const elsewhere = !call.unavailable && open === null;
  const kinds = useLinkedDesignKinds();
  const keptWhole = useLinkedDesignsKeptWhole();
  const { preview, checks } = useMemo((): {
    preview: ChangePreview;
    checks: ChangeChecks;
  } => {
    const preview = previewChanges(open, input, t, locale, designs);
    if (preview.kind !== 'preview') return { preview, checks: {} };
    const checks: ChangeChecks =
      data?.check === undefined ? (data ?? {}) : runChangeCheck(data.check, preview.after, layout);
    return { preview, checks };
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- kinds and keptWhole only invalidate: the check reads the linked-design facts itself
  }, [open, layout, input, t, locale, designs, data, kinds, keptWhole]);
  const findings = useMemo(() => findingRows(checks.findings ?? [], t), [checks, t]);
  const findingsId = useId();
  const groups = useMemo(() => {
    const parsed = proposeChangesInput.safeParse(input);
    if (!parsed.success || preview.kind !== 'preview') return [];
    return changeGroups(parsed.data, layout, preview.after, t, locale, designs, preview.refs);
  }, [input, layout, preview, t, locale, designs]);
  const list = useMemo(() => unitList(locale), [locale]);
  const activeLayerId = useSelectionStore((s) => s.activeLayerId);
  const previewLine = useMemo(() => {
    if (!previewing || preview.kind !== 'preview') return null;
    const changes = placeChanges(layout, preview.after);
    return behind
      ? behindLine(changes, layout, preview.after, activeLayerId, t)
      : besideLine(changes, layout, activeLayerId, t);
  }, [previewing, behind, layout, preview, activeLayerId, t]);
  // Only added bins and categories: the dashed bins are new, not changed.
  const allNew = groups.every((group) => ['add', 'category', 'layer'].includes(group.kind));
  return (
    <>
      {preview.kind === 'preview' && (
        <div className="flex flex-col items-center gap-2 border-y border-stroke-subtle bg-surface px-3.5 pt-3 pb-2.5">
          <AskAiDrawerMap
            grid={preview.grid}
            bins={preview.bins}
            outline={preview.outline}
            label={t('askAi.change.mapLabel')}
            tone="change"
            className="max-w-[300px]"
          />
          {preview.bins.length > 0 && (
            <div className="flex gap-4 text-micro text-content-tertiary" aria-hidden="true">
              {preview.bins.some((bin) => bin.changed) && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-[2px] border-[1.5px] border-dashed border-accent bg-accent-muted" />
                  {allNew ? t('askAi.change.legendNew') : t('askAi.change.legendChanged')}
                </span>
              )}
              {preview.bins.some((bin) => !bin.changed) && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-[2px] bg-stroke-subtle" />
                  {t('askAi.change.legendKept')}
                </span>
              )}
            </div>
          )}
        </div>
      )}
      <div className="space-y-2.5 px-3.5 py-3">
        {groups.length > 0 && (
          <ul className="space-y-2.5">
            {groups.map((group, i) => (
              <GroupRow key={`${group.kind}-${i}`} group={group} t={t} list={list} />
            ))}
          </ul>
        )}
        {checks.checksFailed === true ? (
          <p className="text-xs text-warning">{t('askAi.change.layoutChecksFailed')}</p>
        ) : findings.length > 0 ? (
          <div className="text-xs">
            <div id={findingsId} className="mb-1 font-medium text-content">
              {t('askAi.change.layoutFindingsTitle')}
            </div>
            <ul aria-labelledby={findingsId} className="space-y-0.5">
              {findings.map((row) => (
                <li key={row.key} className={row.problem ? 'text-error' : 'text-warning'}>
                  {t(row.problem ? 'askAi.change.findingProblem' : 'askAi.change.findingWarning', {
                    label: row.label,
                  })}
                  {row.added && (
                    <span className="font-medium"> · {t('askAi.change.findingAdded')}</span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ) : (
          checks.findings !== undefined && (
            <p className="text-xs text-content-secondary">{t('askAi.change.layoutChecksClean')}</p>
          )
        )}
        {previewLine !== null && <p className="text-xs text-content-tertiary">{previewLine}</p>}
        {preview.kind === 'refused' && (
          <p className="text-xs text-warning" role="status">
            {t('askAi.change.refused', { reason: preview.reason })}
          </p>
        )}
        {preview.kind === 'unavailable' && (
          <p className="text-xs text-content-secondary">
            {elsewhere ? t('askAi.change.otherLayout') : t('askAi.change.unavailable')}
          </p>
        )}
      </div>
    </>
  );
}
