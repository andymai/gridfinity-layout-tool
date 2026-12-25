import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { STARTER_IDS } from '@/agent/contract/askFacts';
import type { AskAiAdapter, SituationSource } from '../adapter';
import type { AskAiMode } from '../utils/askAiMode';
import { fixesOf, startersFor } from '../utils/starters';
import type { Fixes, StarterSet } from '../utils/starters';
import { useSituation } from './useSituation';

const NONE: SituationSource = { subscribe: () => () => undefined, get: () => 'default' };
// A drag or a slider writes many times a second, and the checks of a full bin take a while.
const STILL_MS = 800;

/** The starters that fit the work on screen, with a fix once its checks find something to fix. */
export function useStarters(mode: AskAiMode, adapter: AskAiAdapter | null): StarterSet {
  const source = adapter?.situation ?? NONE;
  const situation = useSituation(adapter);
  const subject = useSyncExternalStore(source.subscribe, () => source.subject?.());
  // As text, because a snapshot must be equal while nothing changed.
  const unfit = useSyncExternalStore(source.subscribe, () =>
    STARTER_IDS.filter((id) => source.fits?.(id) === false).join(' ')
  );
  const [found, setFound] = useState<{ adapter: AskAiAdapter; fixes: Fixes | null } | null>(null);
  useEffect(() => {
    if (!adapter?.check) return;
    let live = true;
    const keep = (fixes: Fixes | null): void => {
      if (live) setFound({ adapter, fixes });
    };
    const timer = window.setTimeout(() => {
      adapter.check?.().then(
        (findings) => keep(fixesOf(findings)),
        () => keep(null)
      );
    }, STILL_MS);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [adapter, subject]);
  const fixes = found !== null && found.adapter === adapter ? found.fixes : null;
  return useMemo(
    () => startersFor(mode, situation, new Set(unfit.split(' ')), fixes),
    [mode, situation, unfit, fixes]
  );
}
