import { useMemo } from 'react';
import type { Bin } from '@/core/types';
import type { LabelSuggester } from './useLabelSuggester';
import type {
  LabelGhost,
  LabelSuggestion,
  LabelSuggesterModel,
} from '@/features/bin-inspector/labelSuggest';

export interface LabelSuggestionsResult {
  suggestions: LabelSuggestion[];
  ghost: LabelGhost | null;
}

/**
 * Ranked label suggestions for a bin, derived from the current layout. The
 * live field text (`bin.label`) doubles as the query, so this recomputes as the
 * user types. On-device — no network. An optional trained model adds a learned
 * cross-user prior; heuristics alone run while it's null. Without a suggester
 * there are none.
 */
export function useLabelSuggestions(
  suggester: LabelSuggester | null,
  bin: Bin,
  bins: readonly Bin[],
  maxLength?: number,
  model?: LabelSuggesterModel | null,
  locale?: string
): LabelSuggestionsResult {
  return useMemo(() => {
    if (!suggester) return { suggestions: [], ghost: null };
    const suggestions = suggester.getLabelSuggestions(
      bin.label,
      { target: bin, bins },
      { maxLength, model, locale }
    );
    return { suggestions, ghost: suggester.computeGhost(bin.label, suggestions) };
  }, [suggester, bin, bins, maxLength, model, locale]);
}
