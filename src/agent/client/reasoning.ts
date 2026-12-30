import type { Exchange } from './sessionTypes';

/**
 * Follows the reasoning of one stream into its answer, a blank line between
 * rounds. A round that another level does again takes its reasoning back.
 * Returns false for an event that changes nothing on screen.
 */
export function followReasoning(target: Exchange) {
  let before = target.thinking;
  let roundEnded = false;
  return (event: string, payload: Record<string, unknown>): boolean => {
    if (event === 'thinking' && typeof payload.text === 'string') {
      if (payload.text === '') return false;
      if (roundEnded && target.thinking) target.thinking += '\n\n';
      roundEnded = false;
      target.thinking += payload.text;
    } else if (event === 'message' || event === 'redo') {
      if (event === 'redo') target.thinking = before;
      before = target.thinking;
      roundEnded = true;
    }
    return true;
  };
}
