import type { AppliedBuild } from '@/agent/contract/designScreen';
import { APPLIED_BUILD_WAIT_MS } from '@/agent/contract/designScreenLimits';
import { useSettingsStore } from '@/core/store/settings';
import { useDesignerStore } from '@/features/bin-designer/store';
import { buildsHosted, onBuildsUnhosted } from '@/features/bin-designer/utils/buildHost';
import { buildScreenOf } from './designScreen';

type DesignerState = ReturnType<typeof useDesignerStore.getState>;

/** What an Apply left in the designer. */
interface Written {
  readonly designId: string | null;
  readonly itemKind: DesignerState['itemKind'];
  readonly session: number;
  readonly params: unknown;
}

const writtenOf = (state: DesignerState): Written => ({
  designId: state.currentDesignId,
  itemKind: state.itemKind,
  session: state.designSession,
  params: state.params,
});

/** The first save of an unsaved design gives it an id; that is still this design. */
const holds = (written: Written, state: DesignerState): boolean =>
  state.params === written.params &&
  state.itemKind === written.itemKind &&
  state.designSession === written.session &&
  (written.designId === null || state.currentDesignId === written.designId);

interface Watch {
  result: AppliedBuild | null;
  opened: boolean;
  onEnd: ((build: AppliedBuild) => void) | null;
  stop: () => void;
}

const watches = new Map<string, Watch>();

const ended = (state: 'building' | 'changed' | 'unopened' | 'unknown'): AppliedBuild => ({
  state,
  failure: null,
  warnings: [],
  moreWarnings: 0,
});

/**
 * Watches from the Apply on, because the result's wait starts only after the
 * app's checks: the build can end, and the reader can edit, before it.
 * `first` gives what the Apply left, once the designer shows it.
 */
function watchFrom(
  callId: string,
  first: (state: DesignerState) => Written | 'changed' | null
): void {
  let written: Written | null = null;
  const watch: Watch = { result: null, opened: false, onEnd: null, stop: () => undefined };
  const end = (build: AppliedBuild): void => {
    watch.stop();
    watch.result = build;
    watch.onEnd?.(build);
  };
  const look = (): void => {
    const state = useDesignerStore.getState();
    if (written === null) {
      const seen = first(state);
      if (seen === 'changed') end(ended('changed'));
      if (seen === null || seen === 'changed') return;
      written = seen;
      watch.opened = true;
    }
    if (!holds(written, state)) {
      end(ended('changed'));
      return;
    }
    const nozzle = useSettingsStore.getState().settings.printSettings.nozzleSizeMm;
    const { build, ...screen } = buildScreenOf(state, nozzle);
    if (build !== 'building') end({ state: build, ...screen });
  };
  watch.stop = useDesignerStore.subscribe(look);
  watches.set(callId, watch);
  look();
}

/** Call right after the write of an Apply. */
export function markWritten(callId: string): void {
  watchFrom(callId, writtenOf);
}

/** Call once the Apply saved a new design, before the designer opens it. */
export function markOpening(callId: string, designId: string): void {
  const session = useDesignerStore.getState().designSession;
  watchFrom(callId, (state) => {
    if (state.currentDesignId === designId && state.itemKind === 'bin') return writtenOf(state);
    return state.designSession === session ? null : 'changed';
  });
}

/**
 * The designer's build of what the Apply of `callId` left, once that build
 * ends. An edit, Undo or another design reads as changed, because the build
 * then is of other settings. Undefined for an Apply that wrote nothing.
 */
export function waitForAppliedBuild(
  callId: string,
  signal: AbortSignal,
  limitMs = APPLIED_BUILD_WAIT_MS
): Promise<AppliedBuild | undefined> {
  const watch = watches.get(callId);
  watches.delete(callId);
  if (watch === undefined) return Promise.resolve(undefined);
  if (watch.result !== null) return Promise.resolve(watch.result);
  return new Promise((resolve) => {
    const stops: (() => void)[] = [];
    const end = (build: AppliedBuild): void => {
      for (const stop of stops.splice(0)) stop();
      watch.stop();
      watch.onEnd = null;
      resolve(build);
    };
    watch.onEnd = end;
    const timer = setTimeout(() => end(ended(watch.opened ? 'building' : 'unopened')), limitMs);
    const abort = (): void => end(ended('unknown'));
    signal.addEventListener('abort', abort);
    stops.push(
      () => clearTimeout(timer),
      () => signal.removeEventListener('abort', abort),
      onBuildsUnhosted(abort)
    );
    if (signal.aborted || !buildsHosted()) abort();
  });
}
