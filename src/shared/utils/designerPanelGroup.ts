import type { BinParams } from '@/shared/types/bin';

/** The bin designer's panel groups, top to bottom. */
export const DESIGNER_PANEL_GROUPS = [
  'shape',
  'top',
  'interior',
  'base',
  'text',
  'appearance',
] as const;

export type DesignerPanelGroup = (typeof DESIGNER_PANEL_GROUPS)[number];

/**
 * Where a param is edited. Anything unlisted belongs to Shape, which is what
 * makes this safe to leave alone: a field added later lands on a real group
 * rather than being silently dropped, and a setting in the wrong group is
 * visible where a missing one is not. Shape owns the size, walls, custom
 * footprint, drawer fit, and split fields by that fallback.
 */
const GROUP_OF: Partial<Record<keyof BinParams, DesignerPanelGroup>> = {
  lid: 'top',
  handles: 'shape',
  pullTab: 'shape',
  base: 'base',
  style: 'interior',
  compartments: 'interior',
  scoop: 'interior',
  interiorFilletMm: 'interior',
  label: 'interior',
  slotConfig: 'interior',
  dividerPieces: 'interior',
  inserts: 'interior',
  cutouts: 'interior',
  cutoutConfig: 'interior',
  cutoutGroupNames: 'interior',
  cutoutToolSets: 'interior',
  meshAssets: 'interior',
  knifeRest: 'interior',
  slide: 'interior',
  wallLabelSlots: 'interior',
  floorPattern: 'base',
  surfaceText: 'text',
  textDefaults: 'text',
  wallPattern: 'appearance',
  featureColors: 'appearance',
  gridUnitMm: 'shape',
  gridUnitMmY: 'shape',
  heightUnitMm: 'shape',
};

/** The Top rim fields live in `base` but are edited in Top. */
const TOP_RIM_FIELDS: ReadonlySet<string> = new Set([
  'stackingLip',
  'lipTip',
  'lipNotches',
  'rimFillet',
  'rimFilletRadius',
]);

/** The group that edits a setting, by its dotted path (`lid.enabled`, `base.stackingLip`). */
export function designerPanelGroupOf(path: string): DesignerPanelGroup {
  const [key, field] = path.split('.');
  if (key === 'base' && TOP_RIM_FIELDS.has(field)) return 'top';
  return GROUP_OF[key as keyof BinParams] ?? 'shape';
}
