import { isErr } from '@/core/result';
import { recordBuildDiagnosis } from '@/shared/generation/bridge';
import type { BinParams } from '../types';
import { buildCulprits, withCulpritOff, withEveryCulpritOff } from './buildFeatures';
import type { BuildCulprit } from './buildFeatures';
import { buildDesignPreview } from './designPreviewBuild';
import { validateParamsCompartments } from './validation';
import type { PreviewBuildFailure } from './designPreviewBuild';

export type BuildCause =
  /** The same settings build now, so the failure did not come from them. */
  | { readonly kind: 'builds' }
  /** The bin fails with every feature off, so no feature causes it. */
  | { readonly kind: 'base' }
  /** The first culprit whose fix builds. */
  | { readonly kind: 'culprit'; readonly culprit: BuildCulprit }
  /** Each culprit off alone still fails: two or more fail together. */
  | { readonly kind: 'none' };

export type TryBuild = (params: BinParams, signal: AbortSignal) => Promise<TriedBuild>;

export type TriedBuild =
  | { readonly built: true }
  | { readonly built: false; readonly failure: PreviewBuildFailure | null };

export interface CauseSearch {
  readonly cause: BuildCause;
  /** The failure of the first build, of `params` as they are. */
  readonly failure: PreviewBuildFailure | null;
}

/**
 * Builds `params`, then the bin with every culprit off, then with each culprit
 * off alone, and stops at the first answer. Null when `signal` aborts first.
 */
export async function findBuildCause(
  params: BinParams,
  signal: AbortSignal,
  onStep: (done: number, total: number) => void,
  tryBuild: TryBuild
): Promise<CauseSearch | null> {
  const culprits = buildCulprits(params);
  const total = culprits.length === 0 ? 1 : culprits.length + 2;
  let done = 0;
  const step = async (next: BinParams): Promise<TriedBuild | null> => {
    onStep(done, total);
    const tried = await tryBuild(next, signal);
    done++;
    return signal.aborted ? null : tried;
  };

  const first = await step(params);
  if (first === null) return null;
  if (first.built) return { cause: { kind: 'builds' }, failure: null };
  const found = (cause: BuildCause): CauseSearch => ({ cause, failure: first.failure });
  if (culprits.length === 0) return found({ kind: 'base' });

  const bare = await step(withEveryCulpritOff(params, culprits));
  if (bare === null) return null;
  if (!bare.built) return found({ kind: 'base' });

  for (const culprit of culprits) {
    const tried = await step(withCulpritOff(params, culprit));
    if (tried === null) return null;
    if (tried.built) return found({ kind: 'culprit', culprit });
  }
  return found({ kind: 'none' });
}

/**
 * One build as the designer's preview runs it, apart from the store and the
 * metrics. Rejects when the engine cannot start, which says nothing of the design.
 */
export async function tryPreviewBuild(params: BinParams, signal: AbortSignal): Promise<TriedBuild> {
  if (isErr(validateParamsCompartments(params))) return { built: false, failure: null };
  const out: { tried: TriedBuild | null; unavailable: string | null } = {
    tried: null,
    unavailable: null,
  };
  await buildDesignPreview({
    params,
    signal,
    splitPieces: false,
    untracked: true,
    onDraft: () => undefined,
    onBuilt: () => {
      out.tried = { built: true };
    },
    onError: (message, failure) => {
      if (failure) out.tried = { built: false, failure };
      else out.unavailable = message;
    },
  });
  if (out.unavailable !== null) throw new Error(out.unavailable);
  return out.tried ?? { built: false, failure: null };
}

/** The one metric sample of a finished search: the cause, never the design's own data. */
export function recordCauseSearch(params: BinParams, search: CauseSearch): void {
  const { failure, cause } = search;
  if (failure === null) return;
  const found =
    cause.kind !== 'culprit'
      ? cause.kind
      : cause.culprit.kind === 'pocket'
        ? 'pocket'
        : cause.culprit.id;
  recordBuildDiagnosis({ params, ...failure, cause: found });
}
