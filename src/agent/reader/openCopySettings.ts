import { openCopySettingsInput } from '../contract/openCopySettings';
import type { CopySettingId, OpenCopySettingsData } from '../contract/openCopySettings';

export interface CopySettingsBin {
  readonly name: string;
  /** False for the open design before its first save, which a copy can come from but never go to. */
  readonly saved: boolean;
  readonly parentId?: string;
}

export interface CopyPlan {
  readonly settings: readonly CopySettingId[];
  readonly designs: number;
  readonly skips: number;
}

export interface CopySettingsFacts {
  readonly bins: ReadonlyMap<string, CopySettingsBin>;
  readonly openId: string | null;
  readonly previewActive: boolean;
  plan(
    fromId: string,
    toIds: readonly string[],
    settings: readonly CopySettingId[] | undefined
  ): CopyPlan;
}

export interface PlannedCopy extends CopyPlan {
  readonly fromId: string;
  readonly name: string;
  readonly toIds: readonly string[];
}

export type PreparedCopy =
  | { readonly kind: 'ready'; readonly copy: PlannedCopy }
  | { readonly kind: 'refused'; readonly data: OpenCopySettingsData };

const refused = (reason: string): PreparedCopy => ({
  kind: 'refused',
  data: { outcome: 'refused', reason: reason.slice(0, 400) },
});

const quoted = (ids: readonly string[]): string =>
  ids
    .slice(0, 3)
    .map((id) => JSON.stringify(id))
    .join(', ');

export const COPY_PREVIEW =
  'The bin designer shows a proposed change as a preview, and Copy settings stays off until the reader applies or discards it. Tell the reader to do that, then call open_copy_settings again.';

function sourceOf(
  facts: CopySettingsFacts,
  fromId: string | undefined
): { readonly id: string } | { readonly problem: string } {
  if (fromId === undefined) {
    return facts.openId === null
      ? {
          problem:
            'No bin design is open in the bin designer. Give fromId: the id of the design to copy from, from list_my_designs.',
        }
      : { id: facts.openId };
  }
  return facts.bins.get(fromId)?.saved === true
    ? { id: fromId }
    : {
        problem: `The device holds no saved bin design with the id ${JSON.stringify(fromId)}. Take the ids of bin designs from list_my_designs.`,
      };
}

function targetProblem(
  facts: CopySettingsFacts,
  sourceId: string,
  toIds: readonly string[]
): string | null {
  if (new Set(toIds).size !== toIds.length) {
    return 'toIds names a design more than once. Name each design once.';
  }
  const unknown = toIds.filter((id) => facts.bins.get(id)?.saved !== true);
  if (unknown.length > 0) {
    return `The device holds no saved bin design with the id ${quoted(unknown)}. Take the ids of bin designs from list_my_designs.`;
  }
  if (toIds.includes(sourceId)) {
    return 'toIds names the design to copy from. Leave it out of toIds.';
  }
  const variant = toIds.find((id) => facts.bins.get(id)?.parentId !== undefined);
  const parentId = variant === undefined ? undefined : facts.bins.get(variant)?.parentId;
  if (variant === undefined || parentId === undefined) return null;
  const parent = facts.bins.get(parentId)?.name ?? '';
  return `The design ${JSON.stringify(variant)} is a linked variant of ${JSON.stringify(parent)}, and takes its settings from there. Copy to its parent, id ${JSON.stringify(parentId)}, instead.`;
}

export function prepareCopySettings(facts: CopySettingsFacts | null, input: unknown): PreparedCopy {
  const parsed = openCopySettingsInput.safeParse(input);
  if (!parsed.success) {
    const fields = parsed.error.issues
      .flatMap((issue) => (issue.code === 'unrecognized_keys' ? issue.keys : issue.path))
      .slice(0, 4)
      .map((field) => JSON.stringify(String(field).slice(0, 40)));
    const named = fields.length === 0 ? '' : ` The input has a problem at ${fields.join(', ')}.`;
    return refused(
      `Give toIds, the ids of the designs to copy to, and optionally fromId and settings, with the setting ids of the tool.${named}`
    );
  }
  if (facts === null) return refused("The app could not read the reader's saved designs.");
  if (facts.previewActive) return refused(COPY_PREVIEW);
  const { fromId, toIds, settings } = parsed.data;
  const source = sourceOf(facts, fromId);
  if ('problem' in source) return refused(source.problem);
  const problem = targetProblem(facts, source.id, toIds);
  if (problem !== null) return refused(problem);
  const plan = facts.plan(source.id, toIds, settings);
  if (plan.settings.length === 0) {
    return refused(
      'The design to copy from differs from a new bin in no setting that the window ticks by itself. Name the settings to copy in settings.'
    );
  }
  if (plan.designs === 0) {
    return refused(
      'No design of toIds changes: each one holds these settings already, or cannot take them. Copy other settings, or to other designs.'
    );
  }
  const name = facts.bins.get(source.id)?.name ?? '';
  return { kind: 'ready', copy: { fromId: source.id, name, toIds, ...plan } };
}

export function openedCopy(copy: PlannedCopy): OpenCopySettingsData {
  return {
    outcome: 'opened',
    name: copy.name.slice(0, 100),
    settings: [...copy.settings],
    designs: copy.designs,
    skips: copy.skips,
  };
}
