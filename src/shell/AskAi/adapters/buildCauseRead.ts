import { BUILD_CAUSE_LIMITS } from '@/agent/contract/buildCause';
import type { BuildCauseFix, FindBuildCauseData } from '@/agent/contract/buildCause';
import { POCKET_ID, PROPOSE_CUTOUT_CHANGES } from '@/agent/contract/cutoutChanges';
import { PROPOSE_DESIGN_CHANGES } from '@/agent/contract/designChanges';
import { useDesignerStore } from '@/features/bin-designer/store';
import { buildsHosted, onBuildsUnhosted } from '@/features/bin-designer/utils/buildHost';
import type { BinParams } from '@/features/bin-designer/types';
import { culpritOff } from '@/features/bin-designer/utils/buildFeatures';
import type { BuildCulprit } from '@/features/bin-designer/utils/buildFeatures';
import {
  findBuildCause,
  recordCauseSearch,
  tryPreviewBuild,
} from '@/features/bin-designer/utils/findBuildCause';
import type { TryBuild } from '@/features/bin-designer/utils/findBuildCause';
import { variantsOf } from './designCallShared';

type Settings = Readonly<Record<string, unknown>>;
interface SettingChange {
  readonly path: string;
  readonly value: unknown;
}

const isObject = (value: unknown): value is Settings =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const clip = (text: string, max: number): string =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;

// A key that the patch drops goes as null, which a design change reads as a removal.
function leafChanges(before: unknown, after: unknown, path: string): SettingChange[] {
  if (isObject(before) && isObject(after)) {
    const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
    return [...keys].flatMap((key) => leafChanges(before[key], after[key], `${path}.${key}`));
  }
  if (JSON.stringify(before) === JSON.stringify(after)) return [];
  return [{ path, value: after ?? null }];
}

/** The change that the Find the cause button makes, as the call that proposes it. */
export function causeFix(params: BinParams, culprit: BuildCulprit): BuildCauseFix {
  if (culprit.kind === 'pocket') {
    if (!POCKET_ID.test(culprit.id)) return { tool: 'none', why: 'pocketId' };
    return { tool: PROPOSE_CUTOUT_CHANGES, set: [{ path: `${culprit.id}.hidden`, value: true }] };
  }
  const patch: Settings = culpritOff(params, culprit);
  const live = params as unknown as Settings;
  const set = Object.keys(patch).flatMap((key) => leafChanges(live[key], patch[key], key));
  return { tool: PROPOSE_DESIGN_CHANGES, set };
}

function culpritData(
  params: BinParams,
  culprit: BuildCulprit
): Extract<FindBuildCauseData, { outcome: 'culprit' }>['culprit'] {
  if (culprit.kind === 'feature') return { kind: 'feature', id: culprit.id };
  const pocket = params.cutouts.find((cutout) => cutout.id === culprit.id);
  return {
    kind: 'pocket',
    id: POCKET_ID.test(culprit.id) ? culprit.id : null,
    shape: pocket?.shape ?? 'rectangle',
    label: clip(pocket?.label ?? '', BUILD_CAUSE_LIMITS.NAME),
  };
}

const messageOf = (error: unknown): string =>
  clip(error instanceof Error ? error.message : String(error), BUILD_CAUSE_LIMITS.MESSAGE);

/**
 * Runs the Find the cause search on the open design. A change to the design,
 * the bin designer's close or the time limit ends it with `stopped`; the reader's Stop rejects it, as
 * the chat has moved on.
 */
export async function readBuildCause(
  signal: AbortSignal,
  tryBuild: TryBuild = tryPreviewBuild
): Promise<FindBuildCauseData> {
  const { params, designName, itemKind, currentDesignId } = useDesignerStore.getState();
  if (itemKind !== 'bin') return { outcome: 'noDesign' };
  const design = clip(designName, BUILD_CAUSE_LIMITS.NAME);
  const search = new AbortController();
  // An object, as a narrowed let would read null after the await.
  const ended: { why: 'changed' | 'closed' | 'timeLimit' | null } = { why: null };
  const end = (why: typeof ended.why): void => {
    if (search.signal.aborted) return;
    ended.why = why;
    search.abort();
  };
  const onStop = (): void => end(null);
  signal.addEventListener('abort', onStop);
  // A load or a new design bumps the session, and can leave the params as they
  // were. A first save sets the id of the same design, so the id is not watched.
  const unsubscribe = useDesignerStore.subscribe((now, before) => {
    if (
      now.params !== before.params ||
      now.itemKind !== before.itemKind ||
      now.designSession !== before.designSession
    ) {
      end('changed');
    }
  });
  const unhosted = onBuildsUnhosted(() => end('closed'));
  const timer = setTimeout(() => end('timeLimit'), BUILD_CAUSE_LIMITS.SEARCH_MINUTES * 60_000);
  try {
    if (signal.aborted) end(null);
    else if (!buildsHosted()) end('closed');
    // As the panel has it: the parent's next save rewrites a variant, so a fix
    // here would not last, and the change tools refuse it.
    const { variant } = search.signal.aborted
      ? { variant: false }
      : await variantsOf(currentDesignId);
    const found = search.signal.aborted
      ? null
      : await findBuildCause(params, search.signal, () => undefined, tryBuild);
    // The search checks its signal after each trial, but an end can land in the
    // hop from its return to here.
    if (found === null || search.signal.aborted) {
      if (ended.why === null) throw new Error('The reader stopped the search.');
      return { outcome: 'stopped', design, why: ended.why };
    }
    recordCauseSearch(params, found);
    const failure = found.failure === null ? null : messageOf(found.failure.error);
    const { cause } = found;
    if (cause.kind === 'builds') return { outcome: 'builds', design };
    if (cause.kind !== 'culprit') return { outcome: cause.kind, design, failure };
    return {
      outcome: 'culprit',
      design,
      failure,
      culprit: culpritData(params, cause.culprit),
      fix: variant ? { tool: 'none', why: 'variant' } : causeFix(params, cause.culprit),
    };
  } finally {
    signal.removeEventListener('abort', onStop);
    unsubscribe();
    unhosted();
    clearTimeout(timer);
  }
}
