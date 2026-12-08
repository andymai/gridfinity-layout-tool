import { useSyncExternalStore } from 'react';
import type { AskAiAdapter, AskAiSituation, SituationSource } from '../adapter';

const NONE: SituationSource = { subscribe: () => () => undefined, get: () => 'default' };

/** How the tool on screen stands, as its adapter says it. */
export function useSituation(adapter: AskAiAdapter | null): AskAiSituation {
  const source = adapter?.situation ?? NONE;
  return useSyncExternalStore(source.subscribe, source.get);
}
