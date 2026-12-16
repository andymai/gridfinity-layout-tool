import { useCallback, useEffect, useRef, useState } from 'react';
import { useDesignerStore } from '../store';
import { culpritOff } from '../utils/buildFeatures';
import { findBuildCause, recordCauseSearch, tryPreviewBuild } from '../utils/findBuildCause';
import type { BuildCause, TryBuild } from '../utils/findBuildCause';

export type FindCauseState =
  | { readonly phase: 'idle' }
  | { readonly phase: 'running'; readonly done: number; readonly total: number }
  | { readonly phase: 'found'; readonly cause: BuildCause }
  | { readonly phase: 'failed' };

const IDLE: FindCauseState = { phase: 'idle' };

/**
 * Runs the cause search on the designer's settings. Any change to them ends
 * the search or its answer, because both are of the settings that it started on.
 */
export function useFindCause(tryBuild: TryBuild = tryPreviewBuild): {
  readonly state: FindCauseState;
  readonly start: () => void;
  readonly stop: () => void;
  readonly fix: () => void;
} {
  const [state, setState] = useState<FindCauseState>(IDLE);
  const run = useRef<AbortController | null>(null);

  const stop = useCallback((): void => {
    run.current?.abort();
    run.current = null;
    setState(IDLE);
  }, []);

  useEffect(() => {
    const unsubscribe = useDesignerStore.subscribe((now, before) => {
      if (now.params !== before.params) stop();
    });
    return () => {
      unsubscribe();
      run.current?.abort();
    };
  }, [stop]);

  const start = useCallback((): void => {
    run.current?.abort();
    const controller = new AbortController();
    run.current = controller;
    const { params } = useDesignerStore.getState();
    const live = (): boolean => run.current === controller;
    setState({ phase: 'running', done: 0, total: 1 });
    findBuildCause(
      params,
      controller.signal,
      (done, total) => {
        if (live()) setState({ phase: 'running', done, total });
      },
      tryBuild
    ).then(
      (search) => {
        if (search === null || !live()) return;
        recordCauseSearch(params, search);
        setState({ phase: 'found', cause: search.cause });
      },
      () => {
        if (live()) setState({ phase: 'failed' });
      }
    );
  }, [tryBuild]);

  const fix = useCallback((): void => {
    if (state.phase !== 'found' || state.cause.kind !== 'culprit') return;
    const { params, setParams } = useDesignerStore.getState();
    setParams(culpritOff(params, state.cause.culprit));
  }, [state]);

  return { state, start, stop, fix };
}
