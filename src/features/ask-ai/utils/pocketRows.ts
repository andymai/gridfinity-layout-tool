import type { SettingDiff } from '@/agent/reader/baseplateChanges';
import type { TFunction } from '@/i18n';

/** One pocket that a change adds, changes or removes, as the card lists it. */
export interface PocketChangeRow {
  readonly key: string;
  readonly text: string;
  /** For a changed pocket, each field that moves, from and to. */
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
  knifeSlot: 'binDesigner.cutouts.addKnifeSlot',
  text: 'binDesigner.cutouts.addText',
  path: 'binDesigner.cutouts.shapeName.path',
  mesh: 'binDesigner.cutouts.shapeName.mesh',
};

// The fields that a pocket change sets, with the editor's own labels and units.
const FIELDS: readonly (readonly [string, string, string])[] = [
  ['x', 'binDesigner.cutouts.positionX', ' mm'],
  ['y', 'binDesigner.cutouts.positionY', ' mm'],
  ['width', 'binDesigner.cutouts.width', ' mm'],
  ['depth', 'binDesigner.cutouts.depth', ' mm'],
  ['cutDepth', 'binDesigner.cutouts.cutDepth', ' mm'],
  ['rotation', 'binDesigner.cutouts.rotation', '°'],
  ['label', 'askAi.pockets.label', ''],
];

const isPocket = (value: unknown): value is Pocket => value !== null && typeof value === 'object';

const number = (value: unknown): string =>
  typeof value === 'number' ? String(Math.round(value * 10) / 10) : '';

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

/** The card's lines for pocket changes: what each pocket gains, loses or becomes. */
export function pocketRows(changes: readonly SettingDiff[], t: TFunction): PocketChangeRow[] {
  return changes.flatMap((change): PocketChangeRow[] => {
    const before = isPocket(change.from) ? change.from : null;
    const after = isPocket(change.to) ? change.to : null;
    if (before === null && after !== null) {
      const text = t('askAi.pockets.add', { pocket: nameOf(after, t), place: placeOf(after, t) });
      return [{ key: change.path, text, details: [] }];
    }
    if (before !== null && after === null) {
      return [
        {
          key: change.path,
          text: t('askAi.pockets.remove', { pocket: nameOf(before, t) }),
          details: [],
        },
      ];
    }
    if (before === null || after === null) return [];
    const details = FIELDS.filter(([field]) => before[field] !== after[field]).map(
      ([field, key, unit]) =>
        t('askAi.pockets.field', {
          field: t(key),
          from: valueOf(before[field], unit),
          to: valueOf(after[field], unit),
        })
    );
    return [
      { key: change.path, text: t('askAi.pockets.change', { pocket: nameOf(before, t) }), details },
    ];
  });
}
