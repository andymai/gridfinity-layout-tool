import { useEffect } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useLabsStore } from '@/core/store';
import { FEATURE_FLAGS } from '@/core/labs';
import { checkAskAiAvailability, useAskAiStore } from '@/features/ask-ai/store/askAiStore';
import {
  EngineSelector,
  FeatureCard,
  KERNEL_FEATURE_IDS,
  SparklesIcon,
} from '@/features/labs/components';
import { useTranslation } from '@/i18n';
import { SettingSection } from '../../components/SettingSection/SettingSection';

export function LabsTab() {
  const t = useTranslation();

  // Subscribe to `enabledFeatures` (a fresh object on every toggle) — not the
  // stable `isFeatureEnabled` reference — so the switches re-render when a flag
  // flips.
  const { toggleFeature, enabledFeatures } = useLabsStore(
    useShallow((state) => ({
      toggleFeature: state.toggleFeature,
      enabledFeatures: state.preferences.enabledFeatures,
    }))
  );

  // Ask AI's card shows only while the server's app door is open for this
  // reader, so that turning it on always shows Ask AI.
  const askAiDoor = useAskAiStore((s) => s.door);
  useEffect(() => {
    void checkAskAiAvailability();
  }, []);

  // TODO: show `server_trace` once the scan dialog asks before it uploads a photo.
  const toggleableFeatures = FEATURE_FLAGS.filter(
    (f) =>
      !KERNEL_FEATURE_IDS.some((id) => id === f.id) &&
      (f.id !== 'ask_ai' || askAiDoor) &&
      f.id !== 'server_trace'
  );

  return (
    <div className="space-y-8">
      <SettingSection
        id="labs"
        title={t('settings.labs')}
        hint={t('settings.labsHint')}
        icon={<SparklesIcon className="h-5 w-5 text-accent" />}
      >
        <div className="mb-3">
          <EngineSelector />
        </div>

        {toggleableFeatures.length > 0 ? (
          <div className="space-y-3">
            {toggleableFeatures.map((feature) => {
              const isEnabled = enabledFeatures[feature.id] ?? false;
              return (
                <FeatureCard
                  key={feature.id}
                  feature={feature}
                  isEnabled={isEnabled}
                  onToggle={() => toggleFeature(feature.id)}
                />
              );
            })}
          </div>
        ) : (
          <div className="py-6 text-center text-content-tertiary">
            <SparklesIcon className="mx-auto mb-2 h-10 w-10 opacity-50" />
            <p className="text-sm">{t('settings.labsEmpty')}</p>
            <p className="mt-1 text-xs">{t('settings.labsCheckBack')}</p>
          </div>
        )}
      </SettingSection>
    </div>
  );
}
