import { batch } from '@/core/cqrs';
import { isErr, isOk } from '@/core/result';
import { useLayoutStore } from '@/core/store';
import type { DesignId, LayoutId } from '@/core/types';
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

/** The design that an earlier run made for these bins, when no other layout prints from it. */
async function earlierDesign(
  { params }: BinDesignGroup,
  base: string,
  library: readonly SavedDesign[],
  layoutId: LayoutId
): Promise<SavedDesign | null> {
  const stored = migrateParams(params);
  for (const design of library) {
    if (design.variantOf !== undefined || !isNumbered(design.name, base)) continue;
    if (!sameJson(design.params, stored)) continue;
    // From the chunk that has it already: a static import would split it into a file of its own.
    const { usedInAnotherLayout } = await import('@/features/design-linking/hooks/watchMargins');
    if (!(await usedInAnotherLayout(design.id, layoutId))) return design;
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
  const made = new Set<DesignId>();
  for (const group of groups) {
    const plain = sizeName(group.params);
    const base = group.lent === null ? plain : nameEdge(plain);
    const earlier = await earlierDesign(group, base, library, activeLayoutId);
    let design = earlier;
    if (design === null) {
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
        if (isOk(registerDesign(saved.value))) design = saved.value;
      }
    }
    if (design === null) {
      await drop(made);
      return { kind: 'failed' };
    }
    // Without this note, the overhang would read as one that the person set by hand.
    if (group.lent !== null) noteLentMargin(design.id, group.lent);
    designs.set(group.key, design.id);
  }

  // The person can edit the layout, or open another one, while the designs are saved.
  const now = useLayoutStore.getState();
  const wanted =
    now.activeLayoutId === activeLayoutId ? planBinDesigns(now.layout, defaults) : null;
  const used = new Set<DesignId>();
  let bins = 0;
  batch(() => {
    for (const { key, shape, bins: live } of wanted?.groups ?? []) {
      const id = designs.get(key);
      if (id === undefined) continue;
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
  return used.size === 0
    ? { kind: 'none', left }
    : { kind: 'linked', designs: used.size, bins, left };
}
