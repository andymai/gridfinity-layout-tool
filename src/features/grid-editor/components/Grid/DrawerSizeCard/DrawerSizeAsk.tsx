import { useCallback, useEffect } from 'react';
import { trackDrawerSizePrompt } from '@/shared/analytics/posthog';
import { useDrawerSettings } from '@/shared/hooks/useDrawerSettings';
import { DrawerSizeCard } from '@/features/grid-editor/components/Grid/DrawerSizeCard/DrawerSizeCard';

export interface DrawerSizeAskProps {
  onShown: () => void;
  onDone: () => void;
}

export function DrawerSizeAsk({ onShown, onDone }: DrawerSizeAskProps) {
  const { fitDrawerToMeasurement } = useDrawerSettings();
  useEffect(() => {
    trackDrawerSizePrompt('shown');
    onShown();
  }, [onShown]);
  const handleSet = useCallback(
    (widthMm: number, depthMm: number, heightMm?: number) => {
      if (!fitDrawerToMeasurement(widthMm, depthMm, heightMm)) return;
      trackDrawerSizePrompt('set');
      onDone();
    },
    [fitDrawerToMeasurement, onDone]
  );
  const handleSkip = useCallback(() => {
    trackDrawerSizePrompt('skipped');
    onDone();
  }, [onDone]);
  return <DrawerSizeCard onSet={handleSet} onSkip={handleSkip} />;
}
