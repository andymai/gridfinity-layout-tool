import { CUTOUT_CHANGE_LIMITS, KNIFE_PRESET_IDS } from '@/agent/contract/cutoutChanges';
import type { SettingDiff } from '@/agent/changes/baseplateChanges';
import type { TFunction } from '@/i18n';
import type { CutoutArrayConfig } from '@/shared/types/bin';
import type { PlainToolSetSpec } from '@/shared/types/toolSet';
import { sizeEntries, TOOL_FAMILIES } from '@/shared/toolSets/catalog';
import { arrayInstanceCount } from '@/shared/utils/cutoutArray';
import { ringBounds, rotateAbout } from '@/shared/utils/cutoutOutline';
import { trapezoidEnds } from '@/shared/utils/cutoutTrapezoid';

/** One pocket that a change adds, changes or removes, as the card lists it. */
export interface PocketChangeRow {
  readonly key: string;
  readonly text: string;
  /** What the pocket becomes: each field that moves, or the depth and turn of a new one. */
  readonly details: readonly string[];
}

interface Pocket {
  readonly shape?: unknown;
  readonly label?: unknown;
  readonly [field: string]: unknown;
}

const SHAPES: Readonly<Partial<Record<string, string>>> = {
  rectangle: 'binDesigner.cutouts.addRectangle',
  circle: 'binDesigner.cutouts.addCircle',
  slot: 'binDesigner.cutouts.addSlot',
  polygon: 'binDesigner.cutouts.addPolygon',
  trapezoid: 'binDesigner.cutouts.addTrapezoid',
  knifeSlot: 'binDesigner.cutouts.addKnifeSlot',
  text: 'binDesigner.cutouts.addText',
  path: 'binDesigner.cutouts.shapeName.path',
  mesh: 'binDesigner.cutouts.shapeName.mesh',
};

// The fields that a pocket change can move, with the editor's own labels and units.
const FIELDS: readonly (readonly [string, string, string])[] = [
  ['x', 'binDesigner.cutouts.positionX', ' mm'],
  ['y', 'binDesigner.cutouts.positionY', ' mm'],
  ['width', 'binDesigner.cutouts.width', ' mm'],
  ['depth', 'binDesigner.cutouts.depth', ' mm'],
  ['cutDepth', 'binDesigner.cutouts.cutDepth', ' mm'],
  ['rotation', 'binDesigner.cutouts.rotation', '°'],
  ['sides', 'binDesigner.cutouts.sides', ''],
  ['label', 'binDesigner.cutouts.section.label', ''],
];
// Fields with a line of their own, and the editor's ordering, which a reader does not set.
const NAMED = new Set([
  ...FIELDS.map(([field]) => field),
  'hidden',
  'depthMode',
  'labelMode',
  'taper',
  'groupId',
  'groupOp',
  'zIndex',
  'array',
]);

// A raised shape reads its depth as its height, its chamfer as its root flare and its scoop as its
// top round, as the raised board's inspector labels them. It has no label and no clearance.
const RAISED_FIELDS: readonly (readonly [string, string, string])[] = [
  ...FIELDS.filter(([field]) => field !== 'cutDepth' && field !== 'label'),
  ['cutDepth', 'binDesigner.raisedShapes.height', ' mm'],
  ['scoopRadiusW', 'binDesigner.raisedShapes.topRound', ' mm'],
  ['chamferWidth', 'binDesigner.raisedShapes.rootFlare', ' mm'],
];
const RAISED_NAMED = new Set([
  ...NAMED,
  ...RAISED_FIELDS.map(([field]) => field),
  'scoopRadiusD',
  'entryProfile',
]);
const RAISED_PATH = 'raisedShapes.';
/** A change holds pockets or raised shapes, never both. */
export const areRaised = (changes: readonly SettingDiff[]): boolean =>
  changes.some(({ path }) => path.startsWith(RAISED_PATH));
const ZERO_WHEN_ABSENT: ReadonlySet<string> = new Set(['chamferWidth']);
const WORDS = {
  pocket: {
    add: 'askAi.pockets.add',
    remove: 'askAi.pockets.remove',
    change: 'askAi.pockets.change',
  },
  raised: { add: 'askAi.raised.add', remove: 'askAi.raised.remove', change: 'askAi.raised.change' },
} as const;

const isPocket = (value: unknown): value is Pocket => value !== null && typeof value === 'object';

const number = (value: unknown): string =>
  typeof value === 'number' ? String(Math.round(value * 100) / 100) : '';

function nameOf(pocket: Pocket, t: TFunction): string {
  const named = typeof pocket.shape === 'string' ? pocket.shape : '';
  const key = SHAPES[named];
  const shape = key === undefined ? named : t(key);
  const label = typeof pocket.label === 'string' ? pocket.label : '';
  return label === '' ? shape : t('askAi.pockets.named', { shape, label });
}

function placeOf(pocket: Pocket, t: TFunction): string {
  return t('askAi.pockets.place', {
    width: number(pocket.width),
    depth: number(pocket.depth),
    x: number(pocket.x),
    y: number(pocket.y),
  });
}

const valueOf = (value: unknown, unit: string): string =>
  typeof value === 'number' ? `${number(value)}${unit}` : JSON.stringify(value ?? '');

const modeOf = (pocket: Pocket, t: TFunction): string =>
  t(
    `binDesigner.cutouts.depthMode.${typeof pocket.depthMode === 'string' ? pocket.depthMode : 'fixed'}`
  );

// As the plan of the sockets reads it: a text pocket is its own caption, with no plate.
const isSocket = (pocket: Pocket): boolean =>
  pocket.labelMode === 'socket' && pocket.shape !== 'text';

const labelModeOf = (pocket: Pocket, t: TFunction): string =>
  t(`binDesigner.cutoutLabelMode.${isSocket(pocket) ? 'socket' : 'engrave'}`);

const line = (t: TFunction, key: string, from: string, to: string): string =>
  t('askAi.pockets.field', { field: t(key), from, to });

// A trapezoid reads as the widths of its two ends, as its inspector shows them.
const ENDS = [
  ['top', 'binDesigner.cutouts.topWidth'],
  ['bottom', 'binDesigner.cutouts.bottomWidth'],
] as const;

function endsOf(pocket: Pocket): { readonly top: number; readonly bottom: number } | null {
  if (pocket.shape !== 'trapezoid' || typeof pocket.width !== 'number') return null;
  return trapezoidEnds({
    width: pocket.width,
    taper: typeof pocket.taper === 'number' ? pocket.taper : undefined,
  });
}

/** The room around the part and the entry edge, where the editor starts a pocket with them. */
function fitDetails(pocket: Pocket, t: TFunction): string[] {
  const entry =
    pocket.entryProfile === 'round'
      ? 'binDesigner.cutouts.entryRound'
      : 'binDesigner.cutouts.chamfer';
  const fit = [
    ['clearance', 'binDesigner.cutouts.clearance'],
    ['chamferWidth', entry],
  ] as const;
  return fit.flatMap(([field, key]) => {
    const value = pocket[field];
    return typeof value === 'number' && value > 0 ? [`${t(key)}: ${valueOf(value, ' mm')}`] : [];
  });
}

const KNIFE_PRESETS: ReadonlySet<string> = new Set(KNIFE_PRESET_IDS);

function knifeDetails(pocket: Pocket, t: TFunction): string[] {
  if (pocket.shape !== 'knifeSlot' || !isPocket(pocket.knife)) return [];
  const { presetId, openEnd } = pocket.knife;
  const side = openEnd === 'start' || openEnd === 'end' ? openEnd : 'enclosed';
  return [
    ...(typeof presetId === 'string' && KNIFE_PRESETS.has(presetId)
      ? [
          `${t('binDesigner.cutouts.knifePreset')}: ${t(`binDesigner.cutouts.knifePreset.${presetId}`)}`,
        ]
      : []),
    `${t('binDesigner.cutouts.knifeOpenEnd')}: ${t(`binDesigner.cutouts.knifeOpenEnd.${side}`)}`,
  ];
}

const radius = (value: unknown): number => (typeof value === 'number' ? value : 0);

// The inspector splits the top round into its two axes when they differ.
function topRoundOf(shape: Pocket): string {
  const [w, d] = [radius(shape.scoopRadiusW), radius(shape.scoopRadiusD)];
  return w === d ? `${number(w)} mm` : `${number(w)} × ${number(d)} mm`;
}

const hasTopRound = (shape: Pocket): boolean =>
  radius(shape.scoopRadiusW) > 0 || radius(shape.scoopRadiusD) > 0;

// The raised inspector shows the flare profile with the pockets' Entry edge toggle.
const profileOf = (shape: Pocket, t: TFunction): string =>
  t(`binDesigner.cutouts.entryProfile.${shape.entryProfile === 'round' ? 'round' : 'chamfer'}`);

function raisedDetails(shape: Pocket, t: TFunction): string[] {
  const flare = shape.chamferWidth;
  return [
    ...(hasTopRound(shape)
      ? [`${t('binDesigner.raisedShapes.topRound')}: ${topRoundOf(shape)}`]
      : []),
    ...(typeof flare === 'number' && flare > 0
      ? [
          `${t('binDesigner.raisedShapes.rootFlare')}: ${valueOf(flare, ' mm')}`,
          `${t('binDesigner.cutouts.entryProfile')}: ${profileOf(shape, t)}`,
        ]
      : []),
  ];
}

/** What a new pocket cuts beyond its size and place: its depth, its fit, a turn, the sides of a polygon. */
function addedDetails(pocket: Pocket, t: TFunction, raised: boolean): string[] {
  return [
    ...knifeDetails(pocket, t),
    `${t(raised ? 'binDesigner.raisedShapes.height' : 'binDesigner.cutouts.cutDepth')}: ${valueOf(pocket.cutDepth, ' mm')}`,
    ...(raised ? raisedDetails(pocket, t) : fitDetails(pocket, t)),
    ...(typeof pocket.rotation === 'number' && pocket.rotation !== 0
      ? [`${t('binDesigner.cutouts.rotation')}: ${valueOf(pocket.rotation, '°')}`]
      : []),
    ...(pocket.shape === 'polygon' && typeof pocket.sides === 'number'
      ? [`${t('binDesigner.cutouts.sides')}: ${pocket.sides}`]
      : []),
    ...ENDS.flatMap(([end, key]) => {
      const ends = endsOf(pocket);
      return ends ? [`${t(key)}: ${valueOf(ends[end], ' mm')}`] : [];
    }),
    ...repeatOf(pocket, t),
    ...(!raised && isSocket(pocket)
      ? [`${t('binDesigner.cutoutLabelMode')}: ${labelModeOf(pocket, t)}`]
      : []),
  ];
}

/** Each field that moves, and a line for what the editor's own write changes beside them. */
function changedDetails(before: Pocket, after: Pocket, t: TFunction, raised: boolean): string[] {
  const named = raised ? RAISED_NAMED : NAMED;
  // A raised shape with no round or flare stored has none: 0 mm.
  const read = (shape: Pocket, field: string): unknown =>
    raised && ZERO_WHEN_ABSENT.has(field) ? (shape[field] ?? 0) : shape[field];
  const textOf = (shape: Pocket, field: string, unit: string): string =>
    raised && field === 'scoopRadiusW' ? topRoundOf(shape) : valueOf(read(shape, field), unit);
  const moves = (field: string): boolean =>
    raised && field === 'scoopRadiusW'
      ? topRoundOf(before) !== topRoundOf(after)
      : read(before, field) !== read(after, field);
  const moved = (raised ? RAISED_FIELDS : FIELDS)
    .filter(([field]) => moves(field))
    .map(([field, key, unit]) =>
      line(t, key, textOf(before, field, unit), textOf(after, field, unit))
    );
  const profile =
    raised && profileOf(before, t) !== profileOf(after, t)
      ? [line(t, 'binDesigner.cutouts.entryProfile', profileOf(before, t), profileOf(after, t))]
      : [];
  const [was, now] = [endsOf(before), endsOf(after)];
  const ends =
    was && now
      ? ENDS.filter(([end]) => number(was[end]) !== number(now[end])).map(([end, key]) =>
          line(t, key, valueOf(was[end], ' mm'), valueOf(now[end], ' mm'))
        )
      : [];
  const mode =
    modeOf(before, t) === modeOf(after, t)
      ? []
      : [line(t, 'binDesigner.cutouts.depthMode', modeOf(before, t), modeOf(after, t))];
  const plate =
    labelModeOf(before, t) === labelModeOf(after, t)
      ? []
      : [line(t, 'binDesigner.cutoutLabelMode', labelModeOf(before, t), labelModeOf(after, t))];
  const islands = (pocket: Pocket) => (Array.isArray(pocket.holes) ? pocket.holes.length : 0);
  const kept =
    islands(before) === islands(after)
      ? []
      : [line(t, 'askAi.pockets.islands', String(islands(before)), String(islands(after)))];
  const group =
    before.groupId !== after.groupId && (after.groupId === null || after.groupId === undefined)
      ? [t('askAi.pockets.leavesGroup')]
      : [];
  const hides = after.hidden === true;
  const shown =
    (before.hidden === true) === hides
      ? []
      : [t(hides ? 'binDesigner.shapeList.hide' : 'binDesigner.shapeList.show')];
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  // A socket also turns the label on, as the editor's own switch does.
  const other = [...keys].some(
    (key) =>
      !named.has(key) &&
      !(plate.length > 0 && key === 'engraveLabel') &&
      JSON.stringify(before[key]) !== JSON.stringify(after[key])
  );
  return [
    ...shown,
    ...moved,
    ...profile,
    ...ends,
    ...mode,
    ...plate,
    ...kept,
    ...group,
    ...(other ? [t('askAi.pockets.other')] : []),
  ];
}

function copiesOf(pocket: Pocket): number {
  const config = pocket.array;
  return config === null || typeof config !== 'object'
    ? 1
    : arrayInstanceCount(config as CutoutArrayConfig);
}

// A removal or a change of a repeated pocket goes for each of its copies.
function repeatOf(pocket: Pocket, t: TFunction): string[] {
  const count = copiesOf(pocket);
  return count > 1 ? [t('askAi.pockets.repeat', { count })] : [];
}

/** A change of the copy count, or else the copies that the change goes for. */
function copiesChange(before: Pocket, after: Pocket, t: TFunction): string[] {
  const [was, now] = [copiesOf(before), copiesOf(after)];
  return was === now
    ? repeatOf(after, t)
    : [line(t, 'binDesigner.cutouts.section.repeat', String(was), String(now))];
}

const SET_PATH = 'cutoutToolSets.';
const OP_PATH = /^(arrange|align|distribute|center|fit|flip)\.[1-9][0-9]?$/;
const FIX_PATH = /^applyFix\.[1-9][0-9]?$/;
const SMOOTH_PATH = /^smooth\.[1-9][0-9]?$/;

/** The line for an Outline cleanup: the editor's section label, with the settings that it uses. */
function smoothRow(path: string, op: unknown, t: TFunction): PocketChangeRow[] {
  if (!isPocket(op)) return [];
  const mm = (key: string, value: unknown) =>
    typeof value === 'number' && value > 0 ? [`${t(key)}: ${valueOf(value, ' mm')}`] : [];
  return [
    {
      key: path,
      text: t('binDesigner.cutouts.outline.section'),
      details: [
        ...mm('binDesigner.cutouts.outline.simplify', op.simplify),
        ...(op.curves === true ? [t('binDesigner.cutouts.outline.curves')] : []),
        ...(op.straighten === true ? [t('binDesigner.cutouts.outline.straighten')] : []),
        ...mm('binDesigner.cutouts.outline.roundInside', op.roundInside),
      ],
    },
  ];
}

/** The line for an editor fix: the label of the check list's own Fix button; the pocket follows. */
function fixRow(path: string, fix: unknown, t: TFunction): PocketChangeRow[] {
  if (!isPocket(fix)) return [];
  const text =
    fix.fix === 'island'
      ? t('binDesigner.cutoutEditor.checks.islandFix')
      : t('binDesigner.cutoutEditor.checks.floorFix', {
          mm: CUTOUT_CHANGE_LIMITS.FLOOR_MIN_MM.toFixed(1),
        });
  return [{ key: path, text, details: [] }];
}

// The label of each arrange tool in the cutout editor, by its option.
const OP_LABELS: Readonly<Partial<Record<string, string>>> = {
  arrange: 'binDesigner.cutouts.autoArrange',
  fit: 'binDesigner.cutouts.autoArrange',
  'align.left': 'binDesigner.cutouts.alignLeft',
  'align.centerX': 'binDesigner.cutouts.alignCenterH',
  'align.right': 'binDesigner.cutouts.alignRight',
  'align.top': 'binDesigner.cutouts.alignTop',
  'align.middleY': 'binDesigner.cutouts.alignCenterV',
  'align.bottom': 'binDesigner.cutouts.alignBottom',
  'distribute.horizontal': 'binDesigner.cutouts.distributeH',
  'distribute.vertical': 'binDesigner.cutouts.distributeV',
  'flip.horizontal': 'binDesigner.cutouts.flipHorizontal',
  'flip.vertical': 'binDesigner.cutouts.flipVertical',
  'center.both': 'binDesigner.cutouts.centerInBin',
  'center.x': 'binDesigner.cutouts.centerH',
  'center.y': 'binDesigner.cutouts.centerV',
};

/** The line for an arrange op: the editor's label for its tool; the pockets it moves follow. */
function opRow(path: string, op: unknown, t: TFunction): PocketChangeRow[] {
  if (!isPocket(op) || typeof op.kind !== 'string') return [];
  const option = op.mode ?? op.axis;
  const key = OP_LABELS[typeof option === 'string' ? `${op.kind}.${option}` : op.kind];
  if (key === undefined) return [];
  const smallest = op.smallest;
  if (op.kind === 'fit') {
    const size = isPocket(smallest)
      ? [
          t('askAi.pockets.smallestBin', {
            width: number(smallest.width),
            depth: number(smallest.depth),
          }),
        ]
      : [];
    return [{ key: path, text: t(key), details: size }];
  }
  const details =
    op.kind === 'arrange'
      ? [
          ...(typeof op.gap === 'number'
            ? [`${t('binDesigner.cutouts.gap')}: ${valueOf(op.gap, ' mm')}`]
            : []),
          ...(op.staggered === true ? [t('binDesigner.cutouts.staggered')] : []),
          ...(op.turn === true ? [t('binDesigner.cutouts.turnToFit')] : []),
        ]
      : [];
  return [{ key: path, text: t(key), details }];
}

const isRecipe = (value: unknown): value is PlainToolSetSpec =>
  isPocket(value) &&
  Array.isArray(value.sizes) &&
  (value.units === 'metric' || value.units === 'sae') &&
  typeof value.family === 'string' &&
  Object.hasOwn(TOOL_FAMILIES, value.family);

const at = (pocket: Pocket, field: string): number => {
  const value = pocket[field];
  return typeof value === 'number' ? value : 0;
};

/** The room that a set takes and its lower-left corner, with each part's clearance, as the generator measures it. */
function footprintOf(parts: readonly Pocket[], t: TFunction): string {
  const boxes = parts.map((p) => {
    const pad = at(p, 'clearance');
    const [x, y, w, d] = [at(p, 'x'), at(p, 'y'), at(p, 'width'), at(p, 'depth')];
    const turned = ringBounds(
      [
        [x, y],
        [x + w, y],
        [x + w, y + d],
        [x, y + d],
      ].map(([px, py]) => rotateAbout(px, py, x + w / 2, y + d / 2, at(p, 'rotation')))
    );
    return [turned.minX - pad, turned.minY - pad, turned.maxX + pad, turned.maxY + pad];
  });
  const minX = Math.min(...boxes.map((b) => b[0]));
  const minY = Math.min(...boxes.map((b) => b[1]));
  return t('askAi.pockets.place', {
    width: number(Math.max(...boxes.map((b) => b[2])) - minX),
    depth: number(Math.max(...boxes.map((b) => b[3])) - minY),
    x: number(minX),
    y: number(minY),
  });
}

/** One line for a new tool set, named as the editor names it, with the choices of its recipe. */
function setRow(
  id: string,
  spec: PlainToolSetSpec,
  parts: readonly Pocket[],
  t: TFunction
): PocketChangeRow {
  const family = TOOL_FAMILIES[spec.family];
  const sizes = sizeEntries(family, spec.units, spec.sizes).map((e) => e.key);
  const range = { from: sizes.at(0) ?? '', to: sizes.at(-1) ?? '' };
  const set = t(family.text.group[spec.units], range);
  return {
    key: `${SET_PATH}${id}`,
    text: t('askAi.pockets.addSet', { set }),
    details: [
      footprintOf(parts, t),
      `${t('binDesigner.toolSets.sizes')}: ${sizes.join(', ')}`,
      `${t('binDesigner.toolSets.clearance')}: ${valueOf(spec.clearanceMm, ' mm')}`,
      ...(spec.labelSizeMm > 0
        ? [`${t('binDesigner.toolSets.engraveSizes')}: ${valueOf(spec.labelSizeMm, ' mm')}`]
        : []),
      // The generator drops the channel when the handles share no stretch.
      ...(parts.some((part) => part.toolSetPart === 'channel')
        ? [t('binDesigner.toolSets.fingerChannel')]
        : []),
    ],
  };
}

/** The card's lines for pocket changes: what each pocket gains, loses or becomes. */
export function pocketRows(changes: readonly SettingDiff[], t: TFunction): PocketChangeRow[] {
  const recipes = new Map(
    changes.flatMap((change) =>
      change.path.startsWith(SET_PATH) && change.from === null && isRecipe(change.to)
        ? [[change.path.slice(SET_PATH.length), change.to] as const]
        : []
    )
  );
  const setOf = (pocket: Pocket | null): string | undefined => {
    const groups: unknown = pocket?.parentGroups;
    if (!Array.isArray(groups)) return undefined;
    return (groups as unknown[]).find((g): g is string => typeof g === 'string' && recipes.has(g));
  };
  const added = changes.flatMap((change) =>
    change.from === null && isPocket(change.to) && !change.path.startsWith(SET_PATH)
      ? [change.to]
      : []
  );
  const shown = new Set<string>();
  return changes.flatMap((change): PocketChangeRow[] => {
    if (OP_PATH.test(change.path)) return opRow(change.path, change.to, t);
    if (FIX_PATH.test(change.path)) return fixRow(change.path, change.to, t);
    if (SMOOTH_PATH.test(change.path)) return smoothRow(change.path, change.to, t);
    if (change.path.startsWith(SET_PATH)) return [];
    const before = isPocket(change.from) ? change.from : null;
    const after = isPocket(change.to) ? change.to : null;
    const set = before === null ? setOf(after) : undefined;
    if (set !== undefined) {
      const spec = recipes.get(set);
      if (shown.has(set) || spec === undefined) return [];
      shown.add(set);
      return [
        setRow(
          set,
          spec,
          added.filter((part) => setOf(part) === set),
          t
        ),
      ];
    }
    const raised = change.path.startsWith(RAISED_PATH);
    const words = WORDS[raised ? 'raised' : 'pocket'];
    if (before === null && after !== null) {
      const text = t(words.add, { pocket: nameOf(after, t), place: placeOf(after, t) });
      return [{ key: change.path, text, details: addedDetails(after, t, raised) }];
    }
    if (before !== null && after === null) {
      const text = t(words.remove, {
        pocket: nameOf(before, t),
        place: placeOf(before, t),
      });
      return [{ key: change.path, text, details: repeatOf(before, t) }];
    }
    if (before === null || after === null) return [];
    const text = t(words.change, {
      pocket: nameOf(before, t),
      place: placeOf(before, t),
    });
    return [
      {
        key: change.path,
        text,
        details: [...changedDetails(before, after, t, raised), ...copiesChange(before, after, t)],
      },
    ];
  });
}
