import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { STARTER_IDS } from '@/agent/contract/askFacts';
import type { AskAiAdapter, SituationSource } from '../adapter';
import type { AskAiMode } from '../utils/askAiMode';
import { fixesOf, startersFor } from '../utils/starters';
import type { Fixes, StarterSet } from '../utils/starters';
import { useSituation } from './useSituation';

const NONE: SituationSource = { subscribe: () => () => undefined, get: () => 'default' };
// A drag or a slider writes many times a second, and the checks of a full bin take a while.
const STILL_MS = 800;

interface Found {
  readonly adapter: AskAiAdapter;
  readonly subject: unknown;
  readonly fixes: Fixes | null;
  readonly packs: boolean;
}

export function useStarters(mode: AskAiMode, adapter: AskAiAdapter | null): StarterSet {
  const source = adapter?.situation ?? NONE;
  const situation = useSituation(adapter);
  const subject = useSyncExternalStore(source.subscribe, () => source.subject?.());
  // As text, because a snapshot must be equal while nothing changed.
  const unfit = useSyncExternalStore(source.subscribe, () =>
    STARTER_IDS.filter((id) => source.fits?.(id) === false).join(' ')
  );
  const [found, setFound] = useState<Found | null>(null);
  const checked = useRef<AskAiAdapter | null>(null);
  useEffect(() => {
    // A tool that still loads has no work to check yet.
    if (!adapter?.check || (adapter.situation?.subject && subject === undefined)) return;
    // A row that comes late moves the others, and a click then asks the wrong one.
    const wait = checked.current === adapter ? STILL_MS : 0;
    checked.current = adapter;
    let live = true;
    const timer = window.setTimeout(() => {
      const fixes = adapter.check?.().then(fixesOf, () => null) ?? null;
      const packs = adapter.packsSmaller?.().catch(() => false) ?? false;
      void Promise.all([fixes, packs]).then(([nowFixes, nowPacks]) => {
        if (live) setFound({ adapter, subject, fixes: nowFixes, packs: nowPacks });
      });
    }, wait);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [adapter, subject]);
  const here = found !== null && found.adapter === adapter ? found : null;
  const fixes = here?.fixes ?? null;
  // A click on a fix runs the checks again; one on a pack goes to the model as it is.
  const packs = here !== null && here.subject === subject && here.packs;
  return useMemo(() => {
    const without = new Set(unfit.split(' '));
    if (!packs) without.add('pack');
    return startersFor(mode, situation, without, fixes);
  }, [mode, situation, unfit, fixes, packs]);
}
