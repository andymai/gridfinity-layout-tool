import { DESIGN_READER_LIMITS, otherItem } from '../contract/designReader';
import type { MyDesignData, MyDesignsData, OtherItem } from '../contract/designReader';

const LEFT_OUT = new Set(['meshAssets']);
const UNUSED_FIELDS: ReadonlyMap<string, readonly string[]> = new Map([
  ['slotConfig', ['width', 'depth']],
]);
// JSON.parse makes `__proto__` an own key, and an assignment of it sets a prototype.
const PROTOTYPE_KEYS: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);
const encoder = new TextEncoder();
const bytes = (value: unknown): number => encoder.encode(JSON.stringify(value)).length;
export const clip = (text: string, max: number): string => text.slice(0, max);

export function day(iso: string | undefined): string | null {
  if (iso === undefined) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const text = date.toISOString();
  return /^\d{4}-\d{2}-\d{2}/.test(text) ? text.slice(0, 10) : null;
}

interface Settings {
  readonly settings: Record<string, unknown>;
  readonly cut: { path: string; total: number }[];
}

// Plain JSON within the contract's bounds: a long list keeps its first items
// and is named in `cut`, so the model knows that it sees part of it.
function plain(value: unknown, path: string, depth: number, cut: Settings['cut']): unknown {
  if (value === null || typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') return clip(value, DESIGN_READER_LIMITS.STRING);
  if (depth >= DESIGN_READER_LIMITS.DEPTH - 1) return null;
  if (Array.isArray(value)) {
    if (value.length > DESIGN_READER_LIMITS.LIST_ITEMS && cut.length < DESIGN_READER_LIMITS.CUT) {
      cut.push({
        path: clip(path, DESIGN_READER_LIMITS.CUT_PATH),
        total: Math.min(value.length, 100_000),
      });
    }
    return value
      .slice(0, DESIGN_READER_LIMITS.LIST_ITEMS)
      .map((item, i) => plain(item, `${path}.${i}`, depth + 1, cut));
  }
  if (typeof value !== 'object') return null;
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value).slice(0, DESIGN_READER_LIMITS.KEYS)) {
    if (item === undefined || typeof item === 'function' || PROTOTYPE_KEYS.has(key)) continue;
    out[clip(key, DESIGN_READER_LIMITS.KEY)] = plain(
      item,
      path === '' ? key : `${path}.${key}`,
      depth + 1,
      cut
    );
  }
  return out;
}

export function settingsOf(params: unknown): Settings {
  const cut: Settings['cut'] = [];
  if (params === null || typeof params !== 'object' || Array.isArray(params)) {
    return { settings: {}, cut };
  }
  const kept = Object.fromEntries(
    Object.entries(params)
      .filter(([key]) => !LEFT_OUT.has(key))
      .map(([key, value]) => [key, withoutUnused(key, value)])
  );
  return { settings: plain(kept, '', 0, cut) as Record<string, unknown>, cut };
}

function withoutUnused(key: string, value: unknown): unknown {
  const unused = UNUSED_FIELDS.get(key);
  const held = fields(value);
  if (unused === undefined || held === null) return value;
  return Object.fromEntries(Object.entries(held).filter(([field]) => !unused.includes(field)));
}

export function withUnusedFields(path: string, value: unknown, stored: unknown): unknown {
  const unused = UNUSED_FIELDS.get(path);
  const next = fields(value);
  const held = fields(stored);
  if (unused === undefined || next === null || held === null) return value;
  const carried = Object.entries(held).filter(([field]) => unused.includes(field));
  return { ...Object.fromEntries(carried), ...next };
}

// Over the byte budget, the largest settings go first, and each one that
// goes is named, so the model can say what it did not see.
export function withinBudget(data: MyDesignData): MyDesignData {
  let fitted = data;
  const over = (): boolean => bytes({ design: fitted, missing: null }) > DESIGN_READER_LIMITS.BYTES;
  while (over()) {
    const entries = Object.entries(fitted.settings);
    if (entries.length === 0) break;
    const [largest] = entries.reduce((a, b) => (bytes(b[1]) > bytes(a[1]) ? b : a));
    fitted = {
      ...fitted,
      settings: Object.fromEntries(entries.filter(([key]) => key !== largest)),
      cut: fitted.cut.filter(
        (entry) => entry.path !== largest && !entry.path.startsWith(`${largest}.`)
      ),
      omitted: [...fitted.omitted, largest],
    };
  }
  return fitted;
}

const isSize = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1000;

export function footprint(params: unknown): MyDesignsData['designs'][number]['size'] {
  if (params === null || typeof params !== 'object') return null;
  const { width, depth, height } = params as Record<string, unknown>;
  return isSize(width) && isSize(depth) && isSize(height) ? { width, depth, height } : null;
}

const ITEM_KINDS: readonly unknown[] = otherItem.shape.kind.options;

const fields = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

/**
 * What a stored design that is not a parametric bin is, from its kind,
 * envelope and structure, or undefined where the record does not tell.
 */
export function otherItemOf(
  kind: unknown,
  envelope: unknown,
  structure: unknown
): OtherItem | undefined {
  const env = fields(envelope);
  const body = fields(structure);
  const itemKind = body?.kind ?? kind;
  if (!ITEM_KINDS.includes(itemKind) || env === null) return undefined;
  if (!isSize(env.width) || !isSize(env.depth)) return undefined;
  const imported = itemKind === 'importedMesh' ? (body ?? {}) : {};
  const { heightUnits, volumeMm3, sourceFileName } = imported;
  const size = fields(fields(imported.asset)?.sizeMm);
  // Each measurement is checked on its own, so one bad value leaves the rest.
  const optional = {
    height: heightUnits,
    mesh: size && { x: size.x, y: size.y, z: size.z },
    volume: typeof volumeMm3 === 'number' ? volumeMm3 / 1000 : undefined,
    file:
      typeof sourceFileName === 'string' && sourceFileName !== ''
        ? clip(sourceFileName, 64)
        : undefined,
  };
  const kept = Object.entries(optional).filter(
    ([key, value]) =>
      value !== undefined && otherItem.shape[key as keyof typeof optional].safeParse(value).success
  );
  const item = {
    kind: itemKind,
    width: env.width,
    depth: env.depth,
    ...Object.fromEntries(kept),
  };
  const checked = otherItem.safeParse(item);
  return checked.success ? checked.data : undefined;
}
