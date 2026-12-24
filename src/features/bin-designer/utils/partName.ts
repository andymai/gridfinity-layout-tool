import type { CompartmentConfig, WallSide } from '@/shared/types/bin';
import { getCompartmentReadingOrder } from '@/shared/utils/compartmentGrid';
import type { BinSide } from './partGround';
import type { BinPart } from './partRegions';

type Plain = Exclude<BinPart['kind'], 'wall' | 'wallCutout' | 'compartment'>;

/** The panel's own words, so that a part is called on the model what it is called beside it. */
const PLAIN: Readonly<Record<Plain, string>> = {
  labelTab: 'binDesigner.labelTabs',
  labelSlot: 'help.target.binDesigner.labelSlots.title',
  scoop: 'binDesigner.fingerScoop',
  pullTab: 'binDesigner.pullTab.title',
  handle: 'binDesigner.handles',
  cutout: 'binDesigner.cutoutEditor.boardCutouts',
  lip: 'assembledHeight.stackingLip',
  base: 'binDesigner.colors.base',
  divider: 'binDesigner.part.divider',
  body: 'help.target.binDesigner.walls.title',
  inside: 'binDesigner.interiorDimensions',
};

const WALLS: Readonly<Record<BinSide, string>> = {
  front: 'binDesigner.part.wall.front',
  back: 'binDesigner.part.wall.back',
  left: 'binDesigner.part.wall.left',
  right: 'binDesigner.part.wall.right',
};

const WALL_CUTOUTS: Readonly<Record<WallSide, string>> = {
  front: 'binDesigner.part.wallCutout.front',
  back: 'binDesigner.part.wallCutout.back',
  left: 'binDesigner.part.wallCutout.left',
  right: 'binDesigner.part.wallCutout.right',
  interior: 'binDesigner.part.wallCutout.interior',
};

export interface PartName {
  readonly key: string;
  readonly params?: Readonly<Record<string, number>>;
}

export function partName(part: BinPart, compartments: CompartmentConfig): PartName {
  if (part.kind === 'wall') return { key: WALLS[part.side] };
  if (part.kind === 'wallCutout') {
    return { key: part.side ? WALL_CUTOUTS[part.side] : 'binDesigner.wallCutouts' };
  }
  if (part.kind === 'compartment') {
    const number = getCompartmentReadingOrder(compartments).indexOf(part.id) + 1;
    return { key: 'binDesigner.bento.compartmentFallbackName', params: { number } };
  }
  return { key: PLAIN[part.kind] };
}
