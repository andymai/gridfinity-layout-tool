import type { ReactNode } from 'react';
import { FeatureTip as FeatureTipDot } from '@/shared/components/FeatureTip';
import { FEATURE_TIPS } from '../../data/featureTips';
import type { FeatureTipId } from '../../data/featureTips';

export interface FeatureTipProps {
  readonly tip: FeatureTipId;
  readonly feature: string;
  readonly detail?: ReactNode;
}

export function FeatureTip({ tip, feature, detail }: FeatureTipProps) {
  return <FeatureTipDot tip={FEATURE_TIPS[tip]} feature={feature} detail={detail} />;
}
