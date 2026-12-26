import { batch } from '@/core/cqrs';
import { isErr, isOk } from '@/core/result';
import { useLayoutStore } from '@/core/store';
import type { DesignId, LayoutId } from '@/core/types';
import type { BinParams } from '@/shared/types/bin';
import {
  deleteDesign,
  listDesigns,
  migrateParams,
  registerDesign,
  removeRegistryEntry,
  saveDesign,
} from '@/features/bin-designer';
import type { SavedDesign } from '@/features/bin-designer';
import { defaultsForNewDesign } from '@/features/bin-designer/store/helpers';
import type { Mutations } from '@/shared/contexts';
import { forgetMargin, noteLentMargin } from '@/shared/utils/marginLedger';
import type { LentMargin } from '@/shared/utils/marginLedger';
import { sizeName } from '@/shared/utils/sizeName';
import { sameJson } from '@/shared/utils/stableJson';
import { planBinDesigns } from './planBinDesigns';
import type { BinDesignGroup } from './planBinDesigns';

export type BinDesignsOutcome =
  | {
      readonly kind: 'linked';
      /** The designs that the bins link to now, new and used again. */
      readonly designs: number;
      readonly bins: number;
      /** Bins that no design can be made for. */
      readonly left: number;
    }
  /** A design could not be stored, so nothing changed. */
  | { readonly kind: 'failed' }
  /** No bin got a design: none can be made, or the layout changed meanwhile. */
  | { readonly kind: 'none'; readonly left: number };

const isNumbered = (name: string, base: string): boolean =>
  name === base || (name.startsWith(`${base} `) && /^\d+$/.test(name.slice(base.length + 1)));

function freeName(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base;
  let next = 2;
  while (taken.has(`${base} ${next}`)) next += 1;
  return `${base} ${next}`;
}

interface FoundDesign {
  readonly design: SavedDesign;
  /** The margin that the design holds. */
  readonly lent: LentMargin | null;
}

/** The design that an earlier run made for these bins, when no other layout prints from it. */
async function earlierDesign(
  { params, lent }: BinDesignGroup,
  base: string,
  library: readonly SavedDesign[],
  layoutId: LayoutId
): Promise<FoundDesign | null> {
  const states = [{ stored: migrateParams(params), lent }];
  // After an Undo the design gives the margin back. The link brings it in again, with its note.
  if (lent !== null) {
    states.push({ stored: migrateParams({ ...params, overhang: lent.previous }), lent: null });
  }
  for (const { stored, lent: held } of states) {
    for (const design of library) {
      if (design.variantOf !== undefined || !isNumbered(design.name, base)) continue;
      if (!sameJson(design.params, stored)) continue;
      // From the chunk that has it already: a static import would split it into a file of its own.
      const { usedInAnotherLayout } = await import('@/features/design-linking/hooks/watchMargins');
      if (!(await usedInAnotherLayout(design.id, layoutId))) return { design, lent: held };
    }
  }
  return null;
}

async function drop(ids: Iterable<DesignId>): Promise<void> {
  for (const id of ids) {
    forgetMargin(id);
    if (isOk(await deleteDesign(id))) removeRegistryEntry(id);
  }
}

/**
 * Makes the designs that the open layout's bins lack, and links the bins as one undo step.
 * `nameEdge` names a design for bins that extend into the drawer margin.
 */
export async function createBinDesigns(
  { updateBin }: Pick<Mutations, 'updateBin'>,
  nameEdge: (name: string) => string
): Promise<BinDesignsOutcome> {
  const { activeLayoutId, layout } = useLayoutStore.getState();
  const defaults = defaultsForNewDesign();
  const { groups, left } = planBinDesigns(layout, defaults);
  if (groups.length === 0 || activeLayoutId === null) return { kind: 'none', left };
  const listed = await listDesigns();
  if (isErr(listed)) return { kind: 'failed' };
  const library = listed.value;
  const taken = new Set(library.map(({ name }) => name));
  const designs = new Map<string, DesignId>();
  const chosen = new Map<DesignId, BinParams>();
  const made = new Set<DesignId>();
  for (const group of groups) {
    const plain = sizeName(group.params);
    const base = group.lent === null ? plain : nameEdge(plain);
    // Two margins of one size look the same once both designs gave theirs back.
    const given = new Set(designs.values());
    const free = library.filter(({ id }) => !given.has(id));
    let found = await earlierDesign(group, base, free, activeLayoutId);
    if (found === null) {
      const name = freeName(base, taken);
      const saved = await saveDesign({
        name,
        params: group.params,
        thumbnail: null,
        exportFileNameConfig: null,
      });
      if (isOk(saved)) {
        made.add(saved.value.id);
        taken.add(name);
        if (isOk(registerDesign(saved.value))) found = { design: saved.value, lent: group.lent };
      }
    }
    if (found === null) {
      await drop(made);
      return { kind: 'failed' };
    }
    // Without this note, the overhang would read as one that the person set by hand.
    if (found.lent !== null) noteLentMargin(found.design.id, found.lent);
    designs.set(group.key, found.design.id);
    chosen.set(found.design.id, migrateParams(found.design.params ?? group.params));
  }

  // Another tab can change or delete a design while the later ones are saved.
  const relisted = await listDesigns();
  if (isErr(relisted)) {
    await drop(made);
    return { kind: 'failed' };
  }
  const stored = new Map(relisted.value.map(({ id, params }) => [id, params]));
  const isAsChosen = (id: DesignId): boolean => sameJson(stored.get(id), chosen.get(id));
  // The person can edit the layout, or open another one, while the designs are saved.
  const now = useLayoutStore.getState();
  const wanted =
    now.activeLayoutId === activeLayoutId ? planBinDesigns(now.layout, defaults) : null;
  const used = new Set<DesignId>();
  let bins = 0;
  batch(() => {
    for (const { key, shape, bins: live } of wanted?.groups ?? []) {
      const id = designs.get(key);
      if (id === undefined || !isAsChosen(id)) continue;
      for (const bin of live) {
        const linked = updateBin(bin.id, {
          linkedDesignId: id,
          ...(shape ? { cellMask: shape, halfTurned: false } : {}),
        });
        if (isErr(linked)) continue;
        used.add(id);
        bins += 1;
      }
    }
  });
  await drop([...made].filter((id) => !used.has(id)));
  const stillLeft = wanted?.left ?? 0;
  return used.size === 0
    ? { kind: 'none', left: stillLeft }
    : { kind: 'linked', designs: used.size, bins, left: stillLeft };
}
