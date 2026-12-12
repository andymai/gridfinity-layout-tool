import { join } from 'node:path';
import { describeFeatureTipClips } from '@/test/featureTipClips';
import { LAYOUT_TIPS } from './index';

describeFeatureTipClips(LAYOUT_TIPS, join(__dirname, 'clips'));
