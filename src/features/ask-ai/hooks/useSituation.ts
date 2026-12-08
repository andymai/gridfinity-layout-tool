import { useSyncExternalStore } from 'react';
import type { AskAiAdapter, AskAiSituation, SituationSource } from '../adapter';

const NONE: SituationSource = { subscribe: () => () => undefined, get: () => 'default' };

export function useSituation(adapter: AskAiAdapter | null): AskAiSituation {
  const source = adapter?.situation ?? NONE;
  return useSyncExternalStore(source.subscribe, source.get);
}
