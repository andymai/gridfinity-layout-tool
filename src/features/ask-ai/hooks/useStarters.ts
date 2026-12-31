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
const HOLD_MS = 1000;

interface Found {
  readonly subject: unknown;
  readonly fixes: Fixes | null;
  readonly packs: boolean;
}

interface Visit {
  readonly adapter: AskAiAdapter | null;
  readonly isShown: boolean;
  readonly found: Found | null;
}

interface Progress {
  hasChecked: boolean;
  isShown: boolean;
  inTime: Found | null;
}

export interface Starters extends StarterSet {
  readonly isChecking: boolean;
}

export function useStarters(mode: AskAiMode, adapter: AskAiAdapter | null): Starters {
  const source = adapter?.situation ?? NONE;
  const situation = useSituation(adapter);
  const subject = useSyncExternalStore(source.subscribe, () => source.subject?.());
  // As text, because a snapshot must be equal while nothing changed.
  const unfit = useSyncExternalStore(source.subscribe, () =>
    STARTER_IDS.filter((id) => source.fits?.(id) === false).join(' ')
  );
  const [visit, setVisit] = useState<Visit>({ adapter, isShown: false, found: null });
  if (visit.adapter !== adapter) setVisit({ adapter, isShown: false, found: null });
  const progress = useRef<Progress>({ hasChecked: false, isShown: false, inTime: null });
  useEffect(() => {
    const now: Progress = { hasChecked: false, isShown: false, inTime: null };
    progress.current = now;
    const timer = window.setTimeout(() => {
      if (now.isShown) return;
      now.isShown = true;
      setVisit({ adapter, isShown: true, found: now.inTime });
    }, HOLD_MS);
    return () => window.clearTimeout(timer);
  }, [adapter]);
  useEffect(() => {
    // A tool that still loads has no work to check yet.
    if (!adapter?.check || (adapter.situation?.subject && subject === undefined)) return;
    const now = progress.current;
    let live = true;
    const run = (): void => {
      const isDroppedLate = !now.hasChecked && !now.isShown;
      now.hasChecked = true;
      const fixes = adapter.check?.().then(fixesOf, () => null) ?? null;
      const packs = adapter.packsSmaller?.().catch(() => false) ?? false;
      void fixes?.then((nowFixes) => {
        if (live) now.inTime = { subject, fixes: nowFixes, packs: false };
      });
      void Promise.all([fixes, packs]).then(([nowFixes, nowPacks]) => {
        if (!live || (isDroppedLate && now.isShown)) return;
        now.isShown = true;
        const found = { subject, fixes: nowFixes, packs: nowPacks };
        setVisit({ adapter, isShown: true, found });
      });
    };
    const timer = window.setTimeout(run, now.hasChecked ? STILL_MS : 0);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [adapter, subject]);
  const { found } = visit;
  const isChecking = adapter?.check !== undefined && !visit.isShown;
  const fixes = found?.fixes ?? null;
  // A click on a fix runs the checks again; one on a pack goes to the model as it is.
  const packs = found !== null && found.subject === subject && found.packs;
  return useMemo(() => {
    const without = new Set(unfit.split(' '));
    if (!packs) without.add('pack');
    return { ...startersFor(mode, situation, without, fixes), isChecking };
  }, [mode, situation, unfit, fixes, packs, isChecking]);
}
