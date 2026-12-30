import { CONSTRAINTS } from '@/core/constants';
import { err, isErr, ok } from '@/core/result';
import type { Result } from '@/core/result';
import {
  changePockets,
  checkBinDesign,
  loadBinDesign,
  prepareBinDesign,
} from '@/features/bin-designer/domain';
import { sameJson } from '@/shared/utils/stableJson';
import { unwrap } from '../changes/storedDesigns';
import type { StoredDesign } from '../changes/storedDesigns';
import { CHECK_LIMITS, formatCheckFinding } from '../contract/checks';
import type { McpProposeDesignChangesInput } from '../contract/proposals';
import { pocketRefusal, shown, siblings } from './designBin';

export interface DesignProposal {
  readonly name: string;
  readonly set: NonNullable<McpProposeDesignChangesInput['set']>;
  readonly pockets: NonNullable<McpProposeDesignChangesInput['pockets']>;
  /** What the changes do to the saved design, for the assistant. */
  readonly effect: string;
}

const AGAIN = 'Nothing was sent.';

/**
 * The changes for a saved bin design, run with the checks that the bin
 * designer runs on a change. The app runs them again on the design as the
 * maker has it then.
 */
export function prepareDesignProposal(
  stored: StoredDesign | null,
  input: McpProposeDesignChangesInput
): Result<DesignProposal, string> {
  const design = stored === null ? null : unwrap(stored.design);
  if (design === null) {
    return err('The account has no bin design with this id. list_my_designs gives the ids.');
  }
  if (design.params === undefined) {
    return err(
      'That design is not a parametric bin (for example an imported model or an assembly), so it has no bin settings to change.'
    );
  }
  const set = input.set ?? [];
  const pockets = input.pockets ?? [];
  if (set.length === 0 && pockets.length === 0) {
    return err('Give one setting or more in set, or pockets.');
  }
  const toolSet = pockets.find((change) => change.path.startsWith('toolSet.'));
  if (toolSet !== undefined) {
    return err(
      `pockets ${toolSet.path}: a tool set does not go in a proposal. For a new design with a tool set, call save_design with toolSet.`
    );
  }
  try {
    const base = loadBinDesign(design.params);
    if (base === null) {
      return err(
        'The bin designer does not load this design as the account stores it, so this tool cannot change it.'
      );
    }
    let settings = base;
    const lines: string[] = [];
    if (set.length > 0) {
      const prepared = prepareBinDesign(base, { summary: input.summary, target: 'open', set });
      if (prepared.kind === 'refused') {
        const { data } = prepared;
        if (data.outcome !== 'refused') return err(`The designer refuses these settings. ${AGAIN}`);
        const where = data.path === null ? '' : `${data.path}: `;
        const beside = data.path === null ? '' : siblings(settings, data.path, data.reason);
        return err(`${where}${data.reason}${beside} ${AGAIN}`);
      }
      settings = prepared.params;
      lines.push(
        prepared.changes.length === 0
          ? 'No setting moves: each one has that value.'
          : `Settings that move: ${prepared.changes.map((c) => `${c.path} from ${shown(c.from)} to ${shown(c.to)}`).join('; ')}.`
      );
    }
    const work = { left: CHECK_LIMITS.CALL_WORK };
    if (pockets.length > 0) {
      const changed = changePockets(settings, pockets, undefined, work);
      if (isErr(changed)) return err(`${pocketRefusal(changed.error)} ${AGAIN}`);
      const { params, added, changed: edited, removed } = changed.value;
      settings = params;
      lines.push(`Pockets: ${added} added, ${edited} changed and ${removed} removed.`);
    }
    if (sameJson(settings, base)) {
      return err(`The design has each of these values already. ${AGAIN}`);
    }
    const bed = CONSTRAINTS.PRINT_BED_MM_DEFAULT;
    const findings = checkBinDesign(settings, bed, bed, work).slice(0, CHECK_LIMITS.FINDINGS);
    lines.push(
      findings.length === 0
        ? `The checks of the bin designer on a ${bed} mm print bed find no problem in the design after the changes.`
        : `The checks of the bin designer on a ${bed} mm print bed find, in the design after the changes:`,
      ...findings.map((finding) => formatCheckFinding(finding))
    );
    return ok({ name: design.name.slice(0, 200), set, pockets, effect: lines.join('\n') });
  } catch {
    return err(`The bin designer could not run the changes on this design. ${AGAIN}`);
  }
}
