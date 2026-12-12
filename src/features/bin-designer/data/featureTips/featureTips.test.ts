import { join } from 'node:path';
import { describeFeatureTipClips } from '@/test/featureTipClips';
import { FEATURE_TIPS } from './index';

describeFeatureTipClips(FEATURE_TIPS, join(__dirname, 'clips'));
