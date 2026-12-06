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
  // The phone's clock numbers each report and each upload. The server orders by
  // that number, so a report that the network held back cannot undo a newer one.
  const lastSeq = useRef(0);
  const nextSeq = useCallback((): number => {
    lastSeq.current = Math.max(Date.now(), lastSeq.current + 1);
    return lastSeq.current;
  }, []);

  const upload = useCallback(
    async (svg: string): Promise<ScanUseOutcome> => {
      try {
        const res = await fetch(`/api/scan-session/${token}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ svg, seq: nextSeq() }),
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
    [token, nextSeq]
  );

  const report = useCallback(
    (step: ScanPhoneStep) => {
      // The steps are a courtesy to the computer. A lost one must not stop the scan.
      void fetch(`/api/scan-session/${token}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ step, seq: nextSeq() }),
      }).catch(() => undefined);
    },
    [token, nextSeq]
  );

  return <ScanCaptureFlow layout="page" onUse={upload} onStep={report} />;
}
