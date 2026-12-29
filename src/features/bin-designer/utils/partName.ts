import type { TFunction } from '@/i18n';
import type { BinParams, WallSide } from '@/shared/types/bin';
import { getCompartmentReadingOrder } from '@/shared/utils/compartmentGrid';
import { derivedLabel } from '../components/panel/CutoutsSection/shapeListModel';
import { groupDisplayNames } from '../components/panel/CutoutsSection/toolSets/toolSetName';
import type { BinSide } from './partGround';
import type { BinPart } from './partRegions';

type Plain = Exclude<BinPart['kind'], 'wall' | 'wallCutout' | 'cutout' | 'compartment'>;

/** The panel's own words, so that a part is called on the model what it is called beside it. */
const PLAIN: Readonly<Record<Plain, string>> = {
  labelTab: 'binDesigner.labelTabs',
  labelSlot: 'help.target.binDesigner.labelSlots.title',
  scoop: 'binDesigner.fingerScoop',
  pullTab: 'binDesigner.pullTab.title',
  handle: 'binDesigner.handles',
  lip: 'assembledHeight.stackingLip',
  base: 'binDesigner.colors.base',
  divider: 'binDesigner.part.divider',
  body: 'help.target.binDesigner.walls.title',
  inside: 'binDesigner.interiorDimensions',
  lid: 'binDesigner.lid.enable',
  feet: 'binDesigner.detachableFeet',
  tray: 'binDesigner.slideTray.title',
  rest: 'binDesigner.knifeRest.title',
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

/** As in the list of shapes in the cutout editor. */
function cutoutName(ids: readonly string[], params: BinParams, t: TFunction): string {
  const first = params.cutouts.find(({ id }) => ids.includes(id));
  if (!first) return '';
  const { groupId } = first;
  if (groupId !== null) {
    const names: Partial<Record<string, string>> = groupDisplayNames(
      params.cutoutGroupNames,
      params.cutoutToolSets,
      t
    );
    // Also counts the hidden ones, which are not in `ids`.
    const count = params.cutouts.filter((cutout) => cutout.groupId === groupId).length;
    return names[groupId]?.trim() || t('binDesigner.shapeList.group', { count: String(count) });
  }
  const { key, values } = derivedLabel(first);
  return first.name?.trim() || t(key, values);
}

/** What it is, without the texts that someone wrote in the design. */
function plainCutoutName(ids: readonly string[], params: BinParams, t: TFunction): string {
  const first = params.cutouts.find(({ id }) => ids.includes(id));
  if (first?.shape === 'text' && first.groupId === null) return t('binDesigner.cutouts.addText');
  const cutouts = params.cutouts.map((cutout) => ({ ...cutout, name: undefined }));
  return cutoutName(
    ids,
    { ...params, cutouts, cutoutGroupNames: undefined, cutoutToolSets: undefined },
    t
  );
}

/**
 * Its name in a question to Ask AI, which reads a question as the reader's own words. A design from
 * someone else can have any text as a name, so the names in it stay out.
 */
export function askedPartName(part: BinPart, params: BinParams, t: TFunction): string {
  if (part.kind === 'cutout') return plainCutoutName(part.ids, params, t);
  const name = partName(part, params, t);
  return part.kind === 'divider' ? `${name} (${listedPartName(part, params, t)})` : name;
}

/** Its name in a list with others of its kind, where "Divider" says too little. */
export function listedPartName(part: BinPart, params: BinParams, t: TFunction): string {
  if (part.kind !== 'divider') return partName(part, params, t);
  const order = getCompartmentReadingOrder(params.compartments);
  const [a, b] = part.between.map((id) => order.indexOf(id) + 1).sort((x, y) => x - y);
  return t('binDesigner.angledDividers.rowLabel', { a, b });
}

export function partName(part: BinPart, params: BinParams, t: TFunction): string {
  switch (part.kind) {
    case 'wall':
      return t(WALLS[part.side]);
    case 'wallCutout':
      return t(part.side ? WALL_CUTOUTS[part.side] : 'binDesigner.wallCutouts');
    case 'cutout':
      return cutoutName(part.ids, params, t);
    case 'compartment': {
      const number = getCompartmentReadingOrder(params.compartments).indexOf(part.id) + 1;
      return t('binDesigner.bento.compartmentFallbackName', { number });
    }
    default:
      return t(PLAIN[part.kind]);
  }
}
