import type { ExampleDesign } from '@/features/bin-designer/types/exampleGallery';
import { WALL_CUTOUT_EXAMPLES } from './cutouts';
import { SCOOP_EXAMPLES } from './scoops';
import { LID_EXAMPLES } from './lids';
import { STYLE_EXAMPLES } from './styles';
import { SHOWCASE_EXAMPLES } from './showcase';
import { HERO_EXAMPLES } from './heroes';
import { KNIFE_BLOCK_EXAMPLES } from './knifeBlock';
import { INDEX_BLOCK_EXAMPLES } from './indexBlock';
import { KEYHOLE_BLOCK_EXAMPLES } from './keyholeBlock';

export const EXAMPLE_DESIGNS: readonly ExampleDesign[] = [
  ...WALL_CUTOUT_EXAMPLES,
  ...SCOOP_EXAMPLES,
  ...LID_EXAMPLES,
  ...STYLE_EXAMPLES,
  ...SHOWCASE_EXAMPLES,
  ...HERO_EXAMPLES,
  ...KNIFE_BLOCK_EXAMPLES,
  ...INDEX_BLOCK_EXAMPLES,
  ...KEYHOLE_BLOCK_EXAMPLES,
];
