/**
 * Show a proposed design over the live canvas, then apply or discard it.
 *
 * The preview is a second canvas under a displayed-design provider, fed by
 * `store/designPreview.ts`. Nothing here writes the designer store: the live
 * canvas, autosave, the captures and the undo history stay on the live
 * design. Only `applyDesignPreview` changes the design, through the caller's
 * own mutation.
 *
 * The preview ends on its own when the design moves under it: a change of
 * `params` identity that Apply did not make (an edit, an undo with a cached
 * mesh, which leaves the epoch as it was), another design, or another kind of
 * item. After Apply it stays on top until the live canvas has built the
 * applied epoch, so the old design never shows in between, then fades.
 */

import { useDesignerStore } from '../store/designer';
import { useDesignPreviewStore, type DesignPreviewSession } from '../store/designPreview';
import { copyPreviewViewToLive } from '../components/PreviewCanvas/canvasViews';
import type { BinParams, DesignerState, GenerationResult, SplitPieceMeshEntry } from '../types';

/** How long the preview takes to fade out over the live canvas. */
export const DESIGN_PREVIEW_LEAVE_MS = 220;
/**
 * After the applied mesh lands, how long the preview waits for the live split
 * pieces before it goes anyway. A failed split build reports nothing, and the
 * preview must not stay up for good.
 */
const SPLIT_WAIT_MS = 20_000;

interface Watch {
  readonly id: number;
  readonly controller: AbortController;
  /** The params the preview was opened over, or the ones Apply wrote. */
  params: BinParams;
  designId: string | null;
  readonly itemKind: DesignerState['itemKind'];
  appliedEpoch: number | null;
  /** The live split pieces when Apply ran; the new ones replace this array. */
  appliedSplitPieces: readonly SplitPieceMeshEntry[] | null;
  splitTimer: ReturnType<typeof setTimeout> | null;
  leaveTimer: ReturnType<typeof setTimeout> | null;
  stop: () => void;
}

let nextId = 0;
let watch: Watch | null = null;
let applying = false;

function session(): DesignPreviewSession | null {
  return useDesignPreviewStore.getState().session;
}

function update(id: number, patch: Partial<DesignPreviewSession>): void {
  const current = session();
  if (!current || current.id !== id) return;
  useDesignPreviewStore.setState({ session: { ...current, ...patch } });
}

function stopWatch(): void {
  if (!watch) return;
  watch.controller.abort();
  watch.stop();
  if (watch.splitTimer !== null) clearTimeout(watch.splitTimer);
  if (watch.leaveTimer !== null) clearTimeout(watch.leaveTimer);
  watch = null;
}

function end(): void {
  stopWatch();
  useDesignPreviewStore.setState({ session: null });
}

function beginLeave(w: Watch): void {
  const current = session();
  if (!current || current.id !== w.id || current.phase === 'leaving') return;
  copyPreviewViewToLive();
  update(w.id, { phase: 'leaving' });
  w.leaveTimer = setTimeout(() => {
    if (watch === w) end();
  }, DESIGN_PREVIEW_LEAVE_MS);
}

function appliedMeshShown(w: Watch, live: DesignerState): boolean {
  if (w.appliedEpoch === null || live.generation.builtEpoch < w.appliedEpoch) return false;
  // An errored build has no pieces to wait for.
  if (live.generation.status === 'error') return true;
  const current = session();
  const showsPieces = (current?.splitPieceMeshes.length ?? 0) > 0;
  if (!showsPieces || live.ui.splitPieceMeshes !== w.appliedSplitPieces) return true;
  w.splitTimer ??= setTimeout(() => {
    if (watch === w) beginLeave(w);
  }, SPLIT_WAIT_MS);
  return false;
}

function onDesignerChange(w: Watch, live: DesignerState): void {
  if (watch !== w) return;
  if (live.itemKind !== w.itemKind) {
    clearDesignPreview();
    return;
  }
  if (live.currentDesignId !== w.designId) {
    // The first save of a new design gives it an id; that is still this design.
    if (w.designId !== null && !applying) {
      clearDesignPreview();
      return;
    }
    w.designId = live.currentDesignId;
  }
  if (live.params !== w.params) {
    if (applying) {
      w.params = live.params;
    } else {
      clearDesignPreview();
      return;
    }
  }
  if (session()?.phase === 'applied' && appliedMeshShown(w, live)) beginLeave(w);
}

function startBuild(w: Watch, params: BinParams): void {
  const { signal } = w.controller;
  const fail = (message: string): void => {
    if (signal.aborted) return;
    // A mesh of the proposal before this one would show under these params.
    update(w.id, {
      generation: { status: 'error', mesh: null, isDraft: false },
      splitPieceMeshes: [],
      error: message,
    });
  };
  void import('./designPreviewBuild')
    .then(({ buildDesignPreview }) =>
      buildDesignPreview({
        params,
        signal,
        onDraft: (mesh: GenerationResult) => {
          if (signal.aborted) return;
          update(w.id, { generation: { status: 'generating', mesh, isDraft: true } });
        },
        onBuilt: (mesh, built) => {
          if (signal.aborted) return;
          update(w.id, {
            generation: { status: 'complete', mesh, isDraft: built.isDraft },
            splitPieceMeshes: built.splitPieceMeshes,
            error: null,
          });
        },
        onError: fail,
      })
    )
    .catch((e: unknown) => fail(e instanceof Error ? e.message : String(e)));
}

/**
 * Show `params` as a proposal over the live design. A new proposal replaces
 * the one shown, which stays on screen until the new mesh lands. Refused
 * (false) for anything but a bin.
 */
export function startDesignPreview(params: BinParams): boolean {
  const live = useDesignerStore.getState();
  if (live.itemKind !== 'bin') return false;
  const previous = session();
  stopWatch();

  const id = ++nextId;
  const w: Watch = {
    id,
    controller: new AbortController(),
    params: live.params,
    designId: live.currentDesignId,
    itemKind: live.itemKind,
    appliedEpoch: null,
    appliedSplitPieces: null,
    splitTimer: null,
    leaveTimer: null,
    stop: () => {},
  };
  w.stop = useDesignerStore.subscribe((state) => onDesignerChange(w, state));
  watch = w;

  const keep = previous?.phase === 'open' ? previous : null;
  useDesignPreviewStore.setState({
    session: {
      id,
      phase: 'open',
      error: null,
      params,
      generation: {
        status: 'generating',
        mesh: keep?.generation.mesh ?? null,
        isDraft: keep?.generation.isDraft ?? false,
      },
      splitPieceMeshes: keep?.splitPieceMeshes ?? [],
    },
  });
  startBuild(w, params);
  return true;
}

/** Remove the preview and write nothing: Don't apply, Stop, a new chat. */
export function clearDesignPreview(): void {
  if (!session() && !watch) return;
  copyPreviewViewToLive();
  end();
}

/**
 * Apply the preview: `mutate` writes the proposal into the design (one
 * transaction, one undo step), and the preview stays on top until the live
 * canvas has built it. The params `mutate` writes do not count as a hand edit.
 * False, with `mutate` not run, when no preview is open.
 */
export function applyDesignPreview(mutate: () => void): boolean {
  const w = watch;
  const current = session();
  if (!w || !current || current.id !== w.id || current.phase !== 'open') return false;
  const splitBefore = useDesignerStore.getState().ui.splitPieceMeshes;
  applying = true;
  try {
    mutate();
  } finally {
    applying = false;
  }
  if (watch !== w) return true;

  // The live build of the same params takes over; this one would only race it.
  w.controller.abort();
  if (!current.generation.mesh) {
    // Nothing on screen to hold over the live canvas.
    end();
    return true;
  }
  const live = useDesignerStore.getState();
  w.params = live.params;
  w.appliedEpoch = live.generation.epoch;
  w.appliedSplitPieces = splitBefore;
  update(w.id, { phase: 'applied' });
  if (appliedMeshShown(w, live)) beginLeave(w);
  return true;
}

/** For a page that cannot run the fade, such as a reduced-motion view. */
export function finishDesignPreviewLeave(): void {
  if (session()?.phase === 'leaving') end();
}

/** @internal */
export function _resetDesignPreview(): void {
  end();
  applying = false;
}
