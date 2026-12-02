import { useEffect } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useSettingsStore } from '@/core/store';
import { Switch } from '@/design-system';
import {
  clearEmailContact,
  optInAnalytics,
  optOutAnalytics,
  pruneAnalyticsData,
  isTrackingOptOut,
} from '@/shared/analytics/posthog';
import { useTranslation } from '@/i18n';
import { checkServerTraceDoor, useServerTrace } from '@/shared/scanReview/serverTraceConsent';
import { SettingSection } from '../../components/SettingSection/SettingSection';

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
  // Shows while the trace server is on, and while the reader's yes is kept, so
  // it can always be turned off. A self-hosted copy has no server.
  const showServerTrace = traceDoor === true || traceAnswer === 'allowed';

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
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="text-sm text-content">{t('settings.serverTrace')}</span>
                <p className="mt-0.5 text-xs text-content-disabled">
                  {t('settings.serverTraceHint')}
                </p>
                <p className="mt-1 text-xs text-content-disabled">
                  {t('settings.serverTraceData')}
                </p>
              </div>
              <Switch
                checked={traceAnswer === 'allowed'}
                onChange={(on) => setTraceAnswer(on ? 'allowed' : 'declined')}
                aria-label={t('settings.serverTrace')}
              />
            </div>
          )}
        </div>
      </SettingSection>
    </div>
  );
}
