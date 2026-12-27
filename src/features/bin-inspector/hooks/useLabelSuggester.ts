import { useEffect, useState } from 'react';
import type * as LabelSuggest from '@/features/bin-inspector/labelSuggest';
import { useRetryOnReconnect } from '@/shared/hooks/useRetryOnReconnect';

export type LabelSuggester = typeof LabelSuggest;

let loaded: LabelSuggester | null = null;

/** Import the suggester only through here: with its vocabulary it is too large for the startup JS. */
export async function loadLabelSuggester(): Promise<LabelSuggester> {
  loaded = await import('@/features/bin-inspector/labelSuggest');
  return loaded;
}

/** The suggester, or null until its file has loaded. A label can be typed without it. */
export function useLabelSuggester(): LabelSuggester | null {
  const [suggester, setSuggester] = useState(loaded);
  const [failed, setFailed] = useState(false);
  const attempt = useRetryOnReconnect(failed);

  useEffect(() => {
    if (suggester) return;
    let alive = true;
    loadLabelSuggester().then(
      (module) => {
        if (alive) setSuggester(module);
      },
      () => {
        if (alive) setFailed(true);
      }
    );
    return () => {
      alive = false;
    };
  }, [suggester, attempt]);

  return suggester;
}
