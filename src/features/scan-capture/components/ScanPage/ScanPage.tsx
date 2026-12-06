/**
 * Mobile capture page (`/scan/:token`): the shared scan flow, uploading the
 * outlines to the scan session the desktop is polling.
 */

import { useCallback, useRef } from 'react';
import {
  ScanCaptureFlow,
  type ScanPhoneStep,
  type ScanUseOutcome,
} from '@/shared/scanReview/components/ScanCaptureFlow';

interface ScanPageProps {
  readonly token: string;
}

export function ScanPage({ token }: ScanPageProps) {
  const upload = useCallback(
    async (svg: string): Promise<ScanUseOutcome> => {
      try {
        const res = await fetch(`/api/scan-session/${token}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ svg }),
        });
        if (res.ok) return { kind: 'sent' };
        return {
          kind: 'error',
          messageKey: res.status === 404 ? 'scan.error.expired' : 'scan.error.send',
        };
      } catch {
        return { kind: 'error', messageKey: 'scan.error.send' };
      }
    },
    [token]
  );
  // One report at a time, in order: a late `photo` must not land after its `review`.
  const reports = useRef<Promise<unknown>>(Promise.resolve());
  const report = useCallback(
    (step: ScanPhoneStep) => {
      reports.current = reports.current
        .then(() =>
          fetch(`/api/scan-session/${token}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ step }),
          })
        )
        // The steps are a courtesy to the computer. A lost one must not stop the scan.
        .catch(() => undefined);
    },
    [token]
  );

  return <ScanCaptureFlow layout="page" onUse={upload} onStep={report} />;
}
