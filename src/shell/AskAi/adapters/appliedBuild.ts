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
  | { readonly kind: 'opening'; readonly designId: string; readonly session: number };

const applied = new Map<string, Applied>();

/** Call right after the write of an Apply, so that a later edit reads as a change. */
export function markWritten(callId: string): void {
  const state = useDesignerStore.getState();
  applied.set(callId, { kind: 'written', identity: identityOf(state), params: state.params });
}

/** Call once the Apply saved a new design, before the designer opens it. */
export function markOpening(callId: string, designId: string): void {
  const session = useDesignerStore.getState().designSession;
  applied.set(callId, { kind: 'opening', designId, session });
}

const ended = (state: 'building' | 'changed' | 'unknown'): AppliedBuild => ({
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
        if (state.currentDesignId === mark.designId && state.itemKind === 'bin') {
          target = { identity: identityOf(state), params: state.params };
        } else {
          if (state.designSession !== mark.session) end(ended('changed'));
          return;
        }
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
    const timer = setTimeout(() => end(ended(target === null ? 'unknown' : 'building')), limitMs);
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
