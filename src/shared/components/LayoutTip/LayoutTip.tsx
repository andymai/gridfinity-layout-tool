import { FeatureTip } from '@/shared/components/FeatureTip';
import { LAYOUT_TIPS } from '@/shared/layoutTips';
import type { LayoutTipId } from '@/shared/layoutTips';

export interface LayoutTipProps {
  readonly tip: LayoutTipId;
  readonly feature: string;
}

export function LayoutTip({ tip, feature }: LayoutTipProps) {
  return <FeatureTip tip={LAYOUT_TIPS[tip]} feature={feature} />;
}
