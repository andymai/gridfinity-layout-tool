import type { ReactNode } from 'react';
import { FeatureTip as FeatureTipDot } from '@/shared/components/FeatureTip';
import { BASEPLATE_TIPS } from '../../data/featureTips';
import type { BaseplateTipId } from '../../data/featureTips';

export interface FeatureTipProps {
  readonly tip: BaseplateTipId;
  readonly feature: string;
  readonly detail?: ReactNode;
}

export function FeatureTip({ tip, feature, detail }: FeatureTipProps) {
  return <FeatureTipDot tip={BASEPLATE_TIPS[tip]} feature={feature} detail={detail} />;
}
