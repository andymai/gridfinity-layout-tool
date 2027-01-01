import { useEffect } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useSettingsStore } from '@/core/store';
import { SegmentedControl, Switch } from '@/design-system';
import {
  clearEmailContact,
  optInAnalytics,
  optOutAnalytics,
  pruneAnalyticsData,
  isTrackingOptOut,
} from '@/shared/analytics/posthog';
import { useTranslation } from '@/i18n';
import {
  checkServerTraceDoor,
  selfHosted,
  type ServerTraceAnswer,
  useServerTrace,
} from '@/shared/scanReview/serverTraceConsent';
import { useTraceCounts } from '@/shared/supporter';
import { SettingSection } from '../../components/SettingSection/SettingSection';

type TraceChoice = 'ask' | 'always' | 'never';

const ANSWER_OF: Record<TraceChoice, ServerTraceAnswer | null> = {
  ask: null,
  always: 'allowed',
  never: 'declined',
};

const TRACE_CHOICE_OF: Record<ServerTraceAnswer | 'ask', TraceChoice> = {
  ask: 'ask',
  allowed: 'always',
  declined: 'never',
};

export function PrivacyTab() {
  const t = useTranslation();

  const { analyticsEnabled, updateSetting } = useSettingsStore(
    useShallow((state) => ({
      analyticsEnabled: state.settings.analyticsEnabled,
      updateSetting: state.updateSetting,
    }))
  );

  const browserPrivacySignal = isTrackingOptOut();

  const { traceAnswer, traceDoor, setTraceAnswer } = useServerTrace(
    useShallow((s) => ({ traceAnswer: s.answer, traceDoor: s.door, setTraceAnswer: s.setAnswer }))
  );
  useEffect(() => {
    void checkServerTraceDoor();
  }, []);
  // Shows where the site has the AI trace, and while the reader's answer is
  // kept, so it can always be changed. A self-hosted copy has no AI trace.
  const showServerTrace = !selfHosted() && (traceDoor === true || traceAnswer !== null);
  const traceChoice = TRACE_CHOICE_OF[traceAnswer ?? 'ask'];
  const traceCounts = useTraceCounts();

  const setAnalytics = (enabled: boolean) => {
    updateSetting('analyticsEnabled', enabled);
    if (enabled) {
      optInAnalytics();
    } else {
      clearEmailContact();
      optOutAnalytics();
      pruneAnalyticsData();
    }
  };

  return (
    <div className="space-y-8">
      <SettingSection id="privacy-analytics" title={t('settings.privacy')}>
        {browserPrivacySignal && !analyticsEnabled && (
          <p className="mb-3 rounded-md bg-surface-secondary px-3 py-2 text-xs text-content-secondary">
            {t('settings.browserPrivacySignal')}
          </p>
        )}
        <div className="space-y-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <span className="text-sm text-content">{t('settings.helpImprove')}</span>
              <p className="mt-0.5 text-xs text-content-disabled">
                {t('settings.helpImproveHint')}
              </p>
            </div>
            <Switch
              checked={analyticsEnabled}
              onChange={setAnalytics}
              aria-label={t('settings.toggleUsageData')}
            />
          </div>
          {showServerTrace && (
            <div className="space-y-2">
              <div>
                <span className="text-sm text-content">{t('settings.aiTrace')}</span>
                <p className="mt-0.5 text-xs text-content-disabled">{t('settings.aiTraceHint')}</p>
                <p className="mt-1 text-xs text-content-disabled">
                  {t(traceCounts ? 'settings.aiTraceWhere' : 'settings.aiTraceData')}
                </p>
              </div>
              <SegmentedControl
                size="sm"
                value={traceChoice}
                onChange={(choice) => setTraceAnswer(ANSWER_OF[choice])}
                options={[
                  { value: 'ask', label: t('settings.aiTraceAsk') },
                  { value: 'always', label: t('settings.aiTraceAlways') },
                  { value: 'never', label: t('settings.serverTraceNever') },
                ]}
                aria-label={t('settings.aiTrace')}
              />
            </div>
          )}
        </div>
      </SettingSection>
    </div>
  );
}
