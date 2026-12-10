import { PLAN_LIMITS } from './planInput';

export interface DrawerSpace {
  readonly name: string;
  /** In grid units. */
  readonly width: number;
  readonly depth: number;
  /** In height units. */
  readonly height: number;
}

export interface DrawerUnit {
  readonly label: string;
  readonly width: number;
  readonly depth: number;
  readonly height: number;
  readonly category?: string;
  readonly use?: 'everyday' | 'occasional';
  /** The drawer that the unit must go in. */
  readonly drawer?: string;
  /** False keeps the unit as given, so it fits a drawer only that way. */
  readonly turn?: boolean;
}

export type LeftReason = 'too-tall' | 'too-large' | 'no-room';

export interface DrawerAssignment {
  /** For each drawer, the indexes of its units. */
  readonly byDrawer: readonly (readonly number[])[];
  readonly left: readonly { readonly unit: number; readonly reason: LeftReason }[];
}

const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

export function unitFits(unit: DrawerUnit, space: DrawerSpace): boolean {
  return (
    unit.height <= space.height &&
    ((unit.width <= space.width && unit.depth <= space.depth) ||
      (unit.turn !== false && unit.depth <= space.width && unit.width <= space.depth))
  );
}

function reasonFor(unit: DrawerUnit, spaces: readonly DrawerSpace[]): LeftReason {
  if (!spaces.some((space) => unit.height <= space.height)) return 'too-tall';
  return spaces.some((space) => unitFits(unit, space)) ? 'no-room' : 'too-large';
}

// 0: mostly everyday, 2: mostly occasional, 1: the rest.
function useRank(units: readonly DrawerUnit[]): number {
  const everyday = units.filter((unit) => unit.use === 'everyday').length;
  const occasional = units.filter((unit) => unit.use === 'occasional').length;
  return everyday > occasional ? 0 : occasional > everyday ? 2 : 1;
}

/**
 * Which drawer each unit goes in, by floor area and height. The first drawer
 * is the top one. A unit that names a drawer goes there. A category goes whole
 * into the first drawer with the room, and the categories that people use most
 * go first, so they end at the top. A category that no drawer holds whole
 * goes unit by unit, the largest first. The placement in each drawer comes
 * after, so the area here is the most that a drawer can hold, not a promise.
 */
export function assignDrawers(
  spaces: readonly DrawerSpace[],
  units: readonly DrawerUnit[],
  categories: readonly string[]
): DrawerAssignment {
  const byDrawer = spaces.map((): number[] => []);
  const free = spaces.map((space) => space.width * space.depth);
  const left: { unit: number; reason: LeftReason }[] = [];
  const area = (index: number): number => units[index].width * units[index].depth;
  const hasRoom = (drawer: number, indexes: readonly number[]): boolean =>
    indexes.every((index) => unitFits(units[index], spaces[drawer])) &&
    indexes.reduce((sum, index) => sum + area(index), 0) <= free[drawer] + 1e-9 &&
    byDrawer[drawer].length + indexes.length <= PLAN_LIMITS.BINS_MAX;
  const put = (drawer: number, indexes: readonly number[]): void => {
    byDrawer[drawer].push(...indexes);
    for (const index of indexes) free[drawer] -= area(index);
  };

  const groups = new Map<string, number[]>();
  units.forEach((unit, index) => {
    if (unit.drawer !== undefined) {
      const drawer = spaces.findIndex((space) => same(space.name, unit.drawer ?? ''));
      if (drawer >= 0 && hasRoom(drawer, [index])) put(drawer, [index]);
      else left.push({ unit: index, reason: reasonFor(unit, drawer >= 0 ? [spaces[drawer]] : []) });
      return;
    }
    const at = categories.findIndex((name) => same(name, unit.category ?? ''));
    const key = at >= 0 ? `c${at}` : `u${index}`;
    groups.set(key, [...(groups.get(key) ?? []), index]);
  });

  const ordered = [...groups.values()]
    .map((indexes, order) => ({ indexes, order, rank: useRank(indexes.map((i) => units[i])) }))
    .sort((a, b) => a.rank - b.rank || a.order - b.order);
  for (const { indexes } of ordered) {
    const whole = spaces.findIndex((_, drawer) => hasRoom(drawer, indexes));
    if (whole >= 0) {
      put(whole, indexes);
      continue;
    }
    for (const index of [...indexes].sort((a, b) => area(b) - area(a) || a - b)) {
      const drawer = spaces.findIndex((_, at) => hasRoom(at, [index]));
      if (drawer >= 0) put(drawer, [index]);
      else left.push({ unit: index, reason: reasonFor(units[index], spaces) });
    }
  }
  return {
    byDrawer: byDrawer.map((indexes) => [...indexes].sort((a, b) => a - b)),
    left: left.sort((a, b) => a.unit - b.unit),
  };
}
