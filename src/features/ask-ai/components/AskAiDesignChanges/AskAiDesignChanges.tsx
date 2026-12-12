import { useCallback, useMemo, useSyncExternalStore } from 'react';
import type { PreparedCall } from '@/agent/client/session';
import { CUTOUT_CHANGE_LIMITS } from '@/agent/contract';
import { useTranslation } from '@/i18n';
import { changeOwnerOf } from '../../adapter';
import type { DesignCallData } from '../../utils/designCalls';
import { designRows } from '../../utils/settingRows';
import { pocketRows } from '../../utils/pocketRows';
import { AskAiSettingGroups } from '../AskAiSettingChanges';

const noop = (): void => undefined;

/**
 * A proposed design change on its card: the settings that move, grouped by
 * the designer page that holds them, what happens to the placed bins that
 * link to the design, and how the preview in the bin designer builds.
 */
export function AskAiDesignChanges({
  call,
  previewing,
}: {
  readonly call: PreparedCall;
  /** The card waits in the bin designer, which shows the change. */
  readonly previewing: boolean;
}) {
  const t = useTranslation();
  const data = call.data as DesignCallData | null;
  const owner = changeOwnerOf('design');
  const subscribe = useCallback(
    (listener: () => void) => owner?.subscribe(listener) ?? noop,
    [owner]
  );
  const build = useSyncExternalStore(subscribe, () =>
    previewing ? (owner?.build() ?? null) : null
  );
  const error = useSyncExternalStore(subscribe, () =>
    previewing ? (owner?.buildError() ?? null) : null
  );
  const pockets = data?.pockets === true;
  const groups = useMemo(
    () => (pockets ? [] : designRows(data?.changes ?? [], t)),
    [data, pockets, t]
  );
  const pocketLines = useMemo(
    () => pocketRows((pockets ? data.changes : data?.pocketChanges) ?? [], t),
    [data, pockets, t]
  );
  // An open design marks the pockets of its change as ghosts; a new one shows whole.
  const ghosts = pockets || (data?.target === 'open' && pocketLines.length > 0);
  const plan = data?.plan ?? null;
  const planRows = plan
    ? [
        {
          key: 'resize',
          count: plan.resize,
          text: t('askAi.change.planResize', { count: plan.resize }),
        },
        {
          key: 'locked',
          count: plan.locked,
          text: t('askAi.change.planLocked', { count: plan.locked }),
        },
        {
          key: 'unlink',
          count: plan.unlink,
          text: t('askAi.change.planUnlink', { count: plan.unlink }),
        },
        {
          key: 'variants',
          count: plan.variantBins,
          text: t('askAi.change.planVariants', { count: plan.variantBins }),
        },
      ].filter((row) => row.count > 0)
    : [];
  return (
    <div className="space-y-2.5 border-t border-stroke-subtle px-3.5 py-3">
      {data?.target === 'new' && (
        <p className="text-xs font-medium text-content">
          {t('askAi.change.newDesign', { name: data.name ?? '' })}
        </p>
      )}
      <AskAiSettingGroups groups={groups} />
      {pocketLines.length > 0 && (
        <ul className="space-y-1 text-xs">
          {pocketLines.map((row) => (
            <li key={row.key}>
              <span className="font-medium text-content">{row.text}</span>
              {row.details.length > 0 && (
                <ul className="mt-0.5 space-y-0.5 pl-3 text-content-secondary">
                  {row.details.map((detail) => (
                    <li key={detail}>{detail}</li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
      {data?.thinMm !== undefined && (
        <p className="text-xs text-warning">
          {t('askAi.change.thinGap', {
            mm: data.thinMm.toFixed(1),
            min: CUTOUT_CHANGE_LIMITS.WALL_MIN_MM,
          })}
        </p>
      )}
      {planRows.length > 0 && (
        <div className="text-xs">
          <div className="mb-1 font-medium text-content">{t('askAi.change.planTitle')}</div>
          <ul className="space-y-0.5 text-content-secondary">
            {planRows.map((row) => (
              <li key={row.key}>{row.text}</li>
            ))}
          </ul>
          {plan?.collab && (
            <p className="mt-1 text-content-tertiary">{t('askAi.change.planCollab')}</p>
          )}
        </div>
      )}
      {call.unavailable && (
        <p className="text-xs text-content-secondary">
          {t('askAi.change.openDesigner', { tool: t('toolSwitcher.binDesigner') })}
        </p>
      )}
      {build !== null && (
        <p
          className={build === 'failed' ? 'text-xs text-warning' : 'text-xs text-content-tertiary'}
          role="status"
        >
          {build === 'failed'
            ? t('askAi.change.buildFailed', { reason: error ?? '' })
            : build === 'building'
              ? t('askAi.change.building')
              : ghosts
                ? t('askAi.change.previewingPockets')
                : t('askAi.change.previewingDesign')}
        </p>
      )}
    </div>
  );
}
