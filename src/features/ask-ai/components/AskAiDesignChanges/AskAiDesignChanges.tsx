import { useCallback, useId, useMemo, useSyncExternalStore } from 'react';
import type { PreparedCall } from '@/agent/client/session';
import { useTranslation } from '@/i18n';
import type { TFunction } from '@/i18n';
import { changeOwnerOf } from '../../adapter';
import { useDesignShown } from '../../hooks/useDesignShown';
import type { DesignCallData, DesignPlan } from '../../utils/designCalls';
import { findingRows } from '../../utils/findingRows';
import { designRows } from '../../utils/settingRows';
import { areRaised, pocketRows } from '../../utils/pocketRows';
import { AskAiSettingGroups } from '../AskAiSettingChanges';
import type { ControlLinks } from '../AskAiSettingChanges';

const noop = (): void => undefined;

/**
 * A proposed design change on its card: the settings that move, grouped by
 * the designer page that holds them, what happens to the placed bins that
 * link to the design, what the checks find on the proposed design, and how
 * the preview in the bin designer builds.
 */
function planRowsOf(
  plan: DesignPlan | null,
  t: TFunction
): { readonly key: string; readonly count: number; readonly text: string }[] {
  if (plan === null) return [];
  return [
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
  ].filter((row) => row.count > 0);
}

export function AskAiDesignChanges({
  call,
  previewing,
  behind = false,
  links,
}: {
  readonly call: PreparedCall;
  /** The card waits in the bin designer, which shows the change. */
  readonly previewing: boolean;
  /** The chat covers the designer. */
  readonly behind?: boolean;
  /** Used only while the designer shows the design of the change. */
  readonly links?: ControlLinks;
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
  const onScreen = useDesignShown(data?.target === 'open' ? data : null);
  const pockets = data?.pockets === true;
  const groups = useMemo(
    () => (pockets ? [] : designRows(data?.changes ?? [], t)),
    [data, pockets, t]
  );
  const designs = useMemo(
    () =>
      data?.more === undefined || data.more.length === 0
        ? []
        : [
            { name: data.name ?? '', groups },
            ...data.more.map((design) => ({
              name: design.name,
              groups: designRows(design.changes, t),
            })),
          ],
    [data, groups, t]
  );
  const heading = (name: string): string =>
    data?.target === 'copy'
      ? t('askAi.change.copyDesign', { name, source: data.source ?? '' })
      : t('askAi.change.newDesign', { name });
  const pocketLines = useMemo(
    () => pocketRows((pockets ? data.changes : data?.pocketChanges) ?? [], t),
    [data, pockets, t]
  );
  const findings = useMemo(() => findingRows(data?.findings ?? [], t), [data, t]);
  const findingsId = useId();
  // An open design marks the pockets of its change as ghosts; a new one shows whole.
  const ghosts = pockets || (data?.target === 'open' && pocketLines.length > 0);
  const raised = areRaised((pockets ? data.changes : data?.pocketChanges) ?? []);
  const plan = data?.plan ?? null;
  const planRows = planRowsOf(plan, t);
  const into = data?.into;
  const intoRows = planRowsOf(into?.plan ?? null, t);
  return (
    <div className="space-y-2.5 border-t border-stroke-subtle px-3.5 py-3">
      {designs.length > 0 ? (
        <ul className="space-y-2.5">
          {designs.map((design, index) => (
            <li key={index} data-design={design.name} className="space-y-1.5">
              <p className="text-xs font-medium text-content">{heading(design.name)}</p>
              <AskAiSettingGroups groups={design.groups} />
            </li>
          ))}
        </ul>
      ) : (
        <>
          {data !== null && data.target !== 'open' && (
            <p className="text-xs font-medium text-content">{heading(data.name ?? '')}</p>
          )}
          {into !== undefined && (
            <p className="text-xs text-content-secondary">
              {t('askAi.change.intoOpen', { name: into.name })}
            </p>
          )}
          <AskAiSettingGroups groups={groups} links={onScreen ? links : undefined} />
        </>
      )}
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
      {data?.checksFailed === true ? (
        <p className="text-xs text-warning">{t('askAi.change.checksFailed')}</p>
      ) : findings.length > 0 ? (
        <div className="text-xs">
          <div id={findingsId} className="mb-1 font-medium text-content">
            {t('askAi.change.findingsTitle')}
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
        data?.findings !== undefined && (
          <p className="text-xs text-content-secondary">{t('askAi.change.checksClean')}</p>
        )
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
      {intoRows.length > 0 && into !== undefined && (
        <div className="text-xs">
          <div className="mb-1 font-medium text-content">
            {t('askAi.change.intoPlanTitle', { name: into.name })}
          </div>
          <ul className="space-y-0.5 text-content-secondary">
            {intoRows.map((row) => (
              <li key={row.key}>{row.text}</li>
            ))}
          </ul>
          {into.plan.collab && (
            <p className="mt-1 text-content-tertiary">{t('askAi.change.planCollab')}</p>
          )}
        </div>
      )}
      {call.unavailable && (
        <p className="text-xs text-content-secondary">
          {data?.prepareFailed === true
            ? t('askAi.change.prepareFailed')
            : t('askAi.change.openDesigner', { tool: t('toolSwitcher.binDesigner') })}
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
              : behind
                ? t('askAi.change.previewingBehind')
                : ghosts
                  ? t(raised ? 'askAi.change.previewingRaised' : 'askAi.change.previewingPockets')
                  : t('askAi.change.previewingDesign')}
        </p>
      )}
    </div>
  );
}
