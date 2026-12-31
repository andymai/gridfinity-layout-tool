import { useEffect } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useSettingsStore } from '@/core/store';
import { useFeatureFlag } from '@/shared/hooks/useFeatureFlag';
import { SegmentedControl, Switch } from '@/design-system';
import {
  clearEmailContact,
  optInAnalytics,
  optOutAnalytics,
  pruneAnalyticsData,
  isTrackingOptOut,
} from '@/shared/analytics/posthog';
import { useAskAiStore } from '@/features/ask-ai/store/askAiStore';
import { useTranslation } from '@/i18n';
import {
  aiTraceOn,
  checkServerTraceDoor,
  type ServerTraceAnswer,
  useServerTrace,
} from '@/shared/scanReview/serverTraceConsent';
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
  // The AI trace has its own answer and its own text: it sends the photo to another company.
  // Also as the scans read the switch: a browser that could not save it keeps the GPU trace.
  const labsAiTrace = useFeatureFlag('ai_trace');
  const aiTrace = labsAiTrace && aiTraceOn();
  useEffect(() => {
    void checkServerTraceDoor();
  }, [aiTrace]);
  // Shows while the trace server is on, and while the reader's yes is kept, so
  // it can always be turned off. A self-hosted copy has no server.
  const showServerTrace = traceDoor === true || traceAnswer !== null;
  const askAiOn = useAskAiStore((s) => s.available);
  const traceChoice = TRACE_CHOICE_OF[traceAnswer ?? 'ask'];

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
                <span className="text-sm text-content">
                  {t(aiTrace ? 'settings.aiTrace' : 'settings.serverTrace')}
                </span>
                <p className="mt-0.5 text-xs text-content-disabled">
                  {t(aiTrace ? 'settings.aiTraceHint' : 'settings.serverTraceHint')}
                </p>
                <p className="mt-1 text-xs text-content-disabled">
                  {t(aiTrace ? 'settings.aiTraceData' : 'settings.serverTraceData')}
                </p>
                {askAiOn && !aiTrace && (
                  <p className="mt-1 text-xs text-content-disabled">
                    {t('settings.serverTraceAskAi')}
                  </p>
                )}
              </div>
              <SegmentedControl
                size="sm"
                value={traceChoice}
                onChange={(choice) => setTraceAnswer(ANSWER_OF[choice], aiTrace)}
                options={[
                  {
                    value: 'ask',
                    label: t(aiTrace ? 'settings.aiTraceAsk' : 'settings.serverTraceAsk'),
                  },
                  {
                    value: 'always',
                    label: t(aiTrace ? 'settings.aiTraceAlways' : 'settings.serverTraceAlways'),
                  },
                  { value: 'never', label: t('settings.serverTraceNever') },
                ]}
                aria-label={t(aiTrace ? 'settings.aiTrace' : 'settings.serverTrace')}
              />
            </div>
          )}
        </div>
      </SettingSection>
    </div>
  );
}
