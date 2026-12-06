import type { Status } from './components/ScanCaptureFlow/scanStatus';

/** Where the phone is in a scan, as it reports it to the session that the computer reads. */
export type ScanPhoneStep = 'opened' | 'photo' | 'review';

/**
 * The step to report for a state of the flow, or null to report nothing. The
 * screens after an upload report nothing: the server reads `sent` from the
 * outline's own arrival, so a failed upload never shows as sent.
 */
export function phoneStepOf(kind: Status['kind']): ScanPhoneStep | null {
  switch (kind) {
    case 'capture':
    case 'error':
      return 'opened';
    case 'processing':
      return 'photo';
    case 'review':
    case 'serverOnly':
      return 'review';
    case 'sent':
    case 'finished':
      return null;
  }
}
