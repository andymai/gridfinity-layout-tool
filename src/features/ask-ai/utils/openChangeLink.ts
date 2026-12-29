import type { ChangeSet } from '@/core/cqrs/changeSet';
import { isOk } from '@/core/result';
import type { Result } from '@/core/result';
import { useLayoutStore, useLibraryStore } from '@/core/store';
import { layoutId as toLayoutId } from '@/core/types';
import type { LayoutId } from '@/core/types';
import { decodeChangeLink } from '@/shared/changes/changeLink';
import { clearChangeLinkFromURL } from '@/shared/changes/changeLinkFragment';
import { PREVIEW_KEPT } from '@/shared/utils/previewEdits';

export type Failure =
  | 'update'
  | 'unsupported'
  | 'damaged'
  | 'noLayout'
  | 'proposalNoLayout'
  | 'switchFailed';

export type Opened =
  | { readonly kind: 'ready'; readonly changeSet: ChangeSet }
  | { readonly kind: 'failed'; readonly failure: Failure }
  /** The person kept the open preview, so there is nothing to show. */
  | { readonly kind: 'kept' }
  | { readonly kind: 'reloading' };

export const FAILURE_KEYS = {
  update: 'askAi.handoff.update',
  unsupported: 'askAi.handoff.unsupported',
  damaged: 'askAi.handoff.damaged',
  noLayout: 'askAi.handoff.noLayout',
  proposalNoLayout: 'askAi.proposal.noLayout',
  switchFailed: 'toast.layoutSwitchFailed',
} as const;

export type SwitchLayout = (id: LayoutId) => Promise<Result<unknown, unknown>>;

async function openLink(value: string, switchLayout: SwitchLayout): Promise<Opened> {
  const decoded = await decodeChangeLink(value);
  if (!isOk(decoded)) {
    // A link from a newer deploy: reload into the current bundle, which
    // reads the fragment again. The recovery guard stops a reload loop.
    if (decoded.error.kind === 'newer-version') {
      const { recoverStaleBundle } = await import('@/shared/pwa/staleRecovery');
      const recovers = await recoverStaleBundle('change_link_version', { offerRetry: true }).catch(
        () => false
      );
      if (recovers) return { kind: 'reloading' };
      // It stays in the address until a close, so a reload after the update opens it.
      return { kind: 'failed', failure: 'update' };
    }
    clearChangeLinkFromURL();
    return {
      kind: 'failed',
      failure: decoded.error.kind === 'unsupported' ? 'unsupported' : 'damaged',
    };
  }
  clearChangeLinkFromURL();
  return openChangeSet(decoded.value, switchLayout);
}

/** Opens the layout that a change set is for, when this browser has it. */
export async function openChangeSet(
  changeSet: ChangeSet,
  switchLayout: SwitchLayout,
  missing: Failure = 'noLayout'
): Promise<Opened> {
  const target = toLayoutId(changeSet.layoutId);
  const known = useLibraryStore.getState().library.entries.some((e) => e.id === target);
  if (!known) return { kind: 'failed', failure: missing };
  if (useLayoutStore.getState().activeLayoutId !== target) {
    const switched = await switchLayout(target);
    if (!isOk(switched)) {
      if (switched.error === PREVIEW_KEPT) return { kind: 'kept' };
      return { kind: 'failed', failure: 'switchFailed' };
    }
  }
  return { kind: 'ready', changeSet };
}

// One opening for each link: a dialog that mounts again while the first one
// decodes or switches waits for the same result, so the layout opens once.
let opening: { readonly value: string; readonly result: Promise<Opened> } | null = null;

/** Opens a `#changes=` link: decodes it, then switches to the layout that it is for. */
export function openChangeLink(value: string, switchLayout: SwitchLayout): Promise<Opened> {
  if (opening?.value !== value) opening = { value, result: openLink(value, switchLayout) };
  return opening.result;
}

/** The reader applied or closed the changes, or a test starts over. */
export function forgetChangeLinkOpening(): void {
  opening = null;
}
