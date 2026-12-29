import { CONSTRAINTS } from '@/core/constants';
import { layoutRevision, simulateChangeSet } from '@/core/cqrs/changeSet';
import type { PlainChangeSet } from '@/core/cqrs/changeSet/schema';
import { err, isErr, ok } from '@/core/result';
import type { Result } from '@/core/result';
import { binId, designId } from '@/core/types';
import type { BinId, DesignId, Layout } from '@/core/types';
import type { McpProposeChangesInput } from '../contract/proposals';
import { asLoaded, record, workable } from './storedLayouts';
import type { StoredLayout } from './storedLayouts';

export interface LayoutProposal {
  readonly name: string;
  readonly changeSet: PlainChangeSet;
  readonly bins: number;
  /** The layout after the changes, in the form that the sync store takes. */
  readonly after: Layout;
}

/** The words of a refusal: what did not happen, and the tool to call again. */
export interface RefusalWords {
  readonly nothing: string;
  readonly tool: string;
}

const PROPOSAL: RefusalWords = { nothing: 'Nothing was sent.', tool: 'propose_changes' };

export type DesignHeights = ReadonlyMap<DesignId, number>;

const goesLow = (op: McpProposeChangesInput['ops'][number]): BinId | null =>
  op.op === 'updateBin' &&
  'id' in op.bin &&
  op.set.height !== undefined &&
  op.set.height < CONSTRAINTS.MIN_BIN_HEIGHT
    ? binId(op.bin.id)
    : null;

export const lowersBins = (ops: McpProposeChangesInput['ops']): boolean =>
  ops.some((op) => goesLow(op) !== null);

export function designsOfLowBins(
  stored: StoredLayout | null,
  ops: McpProposeChangesInput['ops']
): DesignId[] {
  const low = new Set(ops.map(goesLow));
  const bins: unknown = record(stored?.layout)?.bins;
  const designs = (Array.isArray(bins) ? bins : []).flatMap((value: unknown) => {
    const bin = record(value);
    return typeof bin?.id === 'string' &&
      low.has(binId(bin.id)) &&
      typeof bin.linkedDesignId === 'string'
      ? [designId(bin.linkedDesignId)]
      : [];
  });
  return [...new Set(designs)];
}

/**
 * The change set for a saved layout, run with the same checks as an edit in
 * the app. The app runs it again on the layout as the maker has it then.
 */
export function prepareLayoutProposal(
  stored: StoredLayout | null,
  input: McpProposeChangesInput,
  designHeights: DesignHeights = new Map(),
  words: RefusalWords = PROPOSAL
): Result<LayoutProposal, string> {
  const raw = record(stored?.layout);
  if (stored === null || raw === null) {
    return err('The account has no layout with this id. list_my_layouts gives the ids.');
  }
  if (!workable(raw)) {
    return err('This layout is outside the limits that these tools work with.');
  }
  try {
    const layout = asLoaded(raw);
    const changeSet: PlainChangeSet = {
      v: 1,
      layoutId: stored.id,
      baseRev: layoutRevision(layout),
      summary: input.summary,
      ops: input.ops,
    };
    const simulated = simulateChangeSet(layout, changeSet, {
      designHeightOf: (design) => designHeights.get(design),
    });
    if (isErr(simulated)) {
      const { opIndex, op, reason } = simulated.error;
      const where = op === null ? 'the changes' : `change ${opIndex + 1} (${op})`;
      return err(
        `The app refuses ${where}: ${JSON.stringify(reason.slice(0, 400))}. ${words.nothing} Read the layout with read_my_layout, fix the changes and call ${words.tool} again.`
      );
    }
    const after = simulated.value.layout;
    return ok({ name: layout.name.slice(0, 200), changeSet, bins: after.bins.length, after });
  } catch {
    return err(`The app could not run the changes on this layout. ${words.nothing}`);
  }
}
