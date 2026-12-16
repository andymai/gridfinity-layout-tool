import type { AppliedBuild } from '@/agent/contract/designScreen';
import { APPLIED_BUILD_WAIT_MS } from '@/agent/contract/designScreenLimits';
import { useSettingsStore } from '@/core/store/settings';
import { useDesignerStore } from '@/features/bin-designer/store';
import { buildsHosted, onBuildsUnhosted } from '@/features/bin-designer/utils/buildHost';
import { identityOf } from './designCallShared';
import { buildScreenOf } from './designScreen';

/** What an Apply left: the design that it wrote, or a new design that the designer opens next. */
interface Written {
  readonly identity: string;
  readonly params: unknown;
}

type Applied =
  | ({ readonly kind: 'written' } & Written)
  | {
      readonly kind: 'opening';
      readonly designId: string;
      readonly session: number;
      readonly stop: () => void;
    }
  | { readonly kind: 'changed' };

const applied = new Map<string, Applied>();

type DesignerState = ReturnType<typeof useDesignerStore.getState>;

/** What the designer shows of a new design: the design once it opens, changed when another design opens first. */
function opened(
  state: DesignerState,
  designId: string,
  session: number
): Written | 'changed' | null {
  if (state.currentDesignId === designId && state.itemKind === 'bin') {
    return { identity: identityOf(state), params: state.params };
  }
  return state.designSession === session ? null : 'changed';
}

/** Call right after the write of an Apply, so that a later edit reads as a change. */
export function markWritten(callId: string): void {
  const state = useDesignerStore.getState();
  applied.set(callId, { kind: 'written', identity: identityOf(state), params: state.params });
}

/**
 * Call once the Apply saved a new design, before the designer opens it. It
 * watches from here, because the design can open and take an edit before the
 * result's wait starts.
 */
export function markOpening(callId: string, designId: string): void {
  const session = useDesignerStore.getState().designSession;
  const stop = useDesignerStore.subscribe(() => {
    const seen = opened(useDesignerStore.getState(), designId, session);
    if (seen === null) return;
    stop();
    applied.set(callId, seen === 'changed' ? { kind: 'changed' } : { kind: 'written', ...seen });
  });
  applied.set(callId, { kind: 'opening', designId, session, stop });
}

const ended = (state: 'building' | 'changed' | 'unopened' | 'unknown'): AppliedBuild => ({
  state,
  failure: null,
  warnings: [],
  moreWarnings: 0,
});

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
  const mark = applied.get(callId);
  applied.delete(callId);
  if (mark === undefined) return Promise.resolve(undefined);
  if (mark.kind === 'changed') return Promise.resolve(ended('changed'));
  if (mark.kind === 'opening') mark.stop();
  return new Promise((resolve) => {
    let target: Written | null = mark.kind === 'written' ? mark : null;
    const stops: (() => void)[] = [];
    const end = (build: AppliedBuild): void => {
      for (const stop of stops.splice(0)) stop();
      resolve(build);
    };
    const look = (): void => {
      const state = useDesignerStore.getState();
      if (mark.kind === 'opening' && target === null) {
        const seen = opened(state, mark.designId, mark.session);
        if (seen === 'changed') end(ended('changed'));
        if (seen === null || seen === 'changed') return;
        target = seen;
      }
      if (target === null) return;
      if (identityOf(state) !== target.identity || state.params !== target.params) {
        end(ended('changed'));
        return;
      }
      const nozzle = useSettingsStore.getState().settings.printSettings.nozzleSizeMm;
      const { build, ...screen } = buildScreenOf(state, nozzle);
      if (build !== 'building') end({ state: build, ...screen });
    };
    const timer = setTimeout(() => end(ended(target === null ? 'unopened' : 'building')), limitMs);
    const abort = (): void => end(ended('unknown'));
    signal.addEventListener('abort', abort);
    stops.push(
      () => clearTimeout(timer),
      () => signal.removeEventListener('abort', abort),
      useDesignerStore.subscribe(look),
      onBuildsUnhosted(abort)
    );
    if (signal.aborted || !buildsHosted()) abort();
    else look();
  });
}
