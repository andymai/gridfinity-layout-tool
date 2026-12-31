import { useEffect } from 'react';
import { checkServerTraceDoor, useServerTrace } from './serverTraceConsent';

/**
 * Whether a scan on this page can send its photo to the AI trace, so the text
 * about where the photo stays must say so. False until the site answers.
 */
export function useAiTraceOffered(): boolean {
  useEffect(() => {
    void checkServerTraceDoor();
  }, []);
  return useServerTrace((s) => s.door === true && s.answer !== 'declined');
}
