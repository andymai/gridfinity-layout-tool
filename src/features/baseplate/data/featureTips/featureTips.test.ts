import { join } from 'node:path';
import { describeFeatureTipClips } from '@/test/featureTipClips';
import { BASEPLATE_TIPS } from './index';

describeFeatureTipClips(BASEPLATE_TIPS, join(__dirname, 'clips'));
