/**
 * "Scan a tool" dialog.
 *
 * Opens on a choice of route: the phone (a QR code to the capture page, whose
 * uploads arrive here) or a photo on this computer (Trace a photo). A manual
 * SVG upload is always offered as a fallback. An outline without real-world
 * scale goes through a scale-confirm step before it becomes a cutout.
 */

import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Dialog, Button } from '@/design-system';
import { useTranslation } from '@/i18n';
import { useToastStore } from '@/core/store/toast';
import { trackEvent } from '@/shared/analytics/posthog';
import { deliverExport } from '@/shared/exportDestination/deliverExport';
import { primeExportFolder } from '@/shared/exportDestination/exportFolder';
import { lazyWithRetry } from '@/shared/utils/lazyWithRetry';
import { isOk } from '@/core/result';
import type { ScanSource } from '@/features/bin-designer/types';
import { MAX_SVG_FILE_SIZE, type ParsedCutoutSpec } from '../svgImport/types';
import {
  isScaledScan,
  parseScanSvg,
  rescaleToLongestMm,
  scaleTargetMm,
  type ParsedScan,
} from './scanIngest';
import { ScanLandingPreview } from './ScanLandingPreview';
import { ScanScaleField } from './ScanScaleField';
import { useScanImport } from './useScanImport';
import { useScanSession } from './useScanSession';
import { ScanPhoneRoute } from './ScanPhoneRoute';
import { ScanRouteChoice } from './ScanRouteChoice';
import { buildCalibrationSheetSvg, CALIBRATION_SHEET_FILENAME } from './calibrationSheetSvg';
import { buildMeasuringStripsSvg, MEASURING_STRIPS_FILENAME } from './measuringStripsSvg';

interface ScanToolDialogProps {
  /**
   * Replaces the default commit into the bin's cutout list. Returns how many
   * specs were consumed (drives the success toast). The Workshop uses this
   * to turn a scan into a cutter profile instead of a bin cutout.
   */
  readonly onImport?: (specs: readonly ParsedCutoutSpec[]) => number;
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onHandedOver?: () => void;
  readonly source: ScanSource;
  /** A photo dropped or pasted on the editor: opens straight into Trace a photo with it. */
  readonly photo?: File | null;
  /** Called once Trace a photo closes, so the caller can let the photo go. */
  readonly onPhotoDone?: () => void;
}

// The tracer and its model load only once someone traces a photo here.
const TraceView = lazyWithRetry(() =>
  import('../../../TraceView/TraceView').then((m) => ({ default: m.TraceView }))
);

type Stage =
  | { readonly kind: 'awaiting' }
  | {
      readonly kind: 'review';
      readonly svg: string;
      readonly parsed: ParsedScan;
      readonly targetText: string;
    }
  // A sized scan from the phone, shown on the floor of the bin before it becomes cutouts.
  | { readonly kind: 'landing'; readonly specs: readonly ParsedCutoutSpec[] };

export function ScanToolDialog({
  open,
  onClose,
  onHandedOver,
  onImport,
  source,
  photo,
  onPhotoDone,
}: ScanToolDialogProps) {
  const t = useTranslation();
  const addToast = useToastStore((s) => s.addToast);
  const { addScanCutouts: addToCutouts } = useScanImport();
  const addScanCutouts = onImport ?? addToCutouts;
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [stage, setStage] = useState<Stage>({ kind: 'awaiting' });
  const [added, setAdded] = useState(0);
  const [tracing, setTracing] = useState(false);
  const [route, setRoute] = useState<'choose' | 'phone'>('choose');
  // Latched once the phone route is picked, so going Back to the choice keeps
  // the session polling: a phone already on the capture page can still deliver.
  const [phoneStarted, setPhoneStarted] = useState(false);
  const [sessionAttempt, setSessionAttempt] = useState(0);
  // Each route swap unmounts the focused control, so focus is handed on
  // explicitly or it falls out of the dialog's focus trap.
  const backButtonRef = useRef<HTMLButtonElement | null>(null);
  const phoneCardRef = useRef<HTMLElement | null>(null);
  const focusOnRoute = useRef(false);
  useEffect(() => {
    if (!focusOnRoute.current) return;
    focusOnRoute.current = false;
    (route === 'phone' ? backButtonRef : phoneCardRef).current?.focus();
  }, [route]);

  // Counted on the closed-to-open edge only, with the source it opened from.
  const wasOpen = useRef(false);
  useEffect(() => {
    if (open && !wasOpen.current) trackEvent('scan_opened', { source });
    wasOpen.current = open;
  }, [open, source]);

  // A scan can arrive while another one is on screen; read the live stage from
  // a ref (the poll fires outside render) and hold each latecomer until we're
  // back to awaiting, rather than clobbering the one in progress.
  const stageRef = useRef(stage);
  useEffect(() => {
    stageRef.current = stage;
  }, [stage]);
  const pendingScansRef = useRef<{ svg: string; source: 'phone' | 'desktop' }[]>([]);
  const landingRef = useRef<HTMLDivElement | null>(null);
  // The ref moves with the call, not with the next render: two scans can
  // arrive in one tick, and the second must see the first on screen.
  const show = useCallback((next: Stage) => {
    stageRef.current = next;
    setStage(next);
  }, []);

  const reset = useCallback(() => {
    setStage({ kind: 'awaiting' });
    setAdded(0);
    setTracing(false);
    setRoute('choose');
    setPhoneStarted(false);
    pendingScansRef.current = [];
  }, []);
  const handleClose = useCallback(() => {
    reset();
    onClose();
  }, [reset, onClose]);
  const handleAskedAi = useCallback(() => {
    reset();
    (onHandedOver ?? onClose)();
  }, [reset, onHandedOver, onClose]);

  const ingestSvg = useCallback(
    (svg: string, source: 'phone' | 'desktop' = 'phone') => {
      const result = parseScanSvg(svg);
      if (!isOk(result)) {
        addToast(t('toast.scanImport.parseFailed'), 'error');
        trackEvent('scan_import', { success: false, error_code: result.error.code });
        return;
      }
      if (stageRef.current.kind !== 'awaiting') {
        pendingScansRef.current.push({ svg, source });
        return;
      }
      // The phone already rectified to true mm (a card was in frame), so the
      // specs are to scale and skip the scale-confirm step. On the way into a
      // bin they show on its floor first; a photo traced on this computer was
      // reviewed there already, and a cutter profile has no floor.
      if (isScaledScan(svg) && source === 'phone' && !onImport) {
        show({ kind: 'landing', specs: result.value.specs });
        return;
      }
      if (isScaledScan(svg)) {
        const count = addScanCutouts(result.value.specs);
        trackEvent('scan_import', {
          success: true,
          shape_count: count,
          source: source === 'desktop' ? 'desktop_trace' : 'phone_mm',
        });
        addToast(t('toast.scanImport.success', { count }), 'success');
        setAdded((n) => n + count);
        return;
      }
      // Start the field empty rather than pre-filling the traced pixel extent:
      // those pixels aren't millimetres, and accepting the prefill produced a
      // wildly oversized cutout. Forcing a measurement keeps the import to scale.
      show({
        kind: 'review',
        svg,
        parsed: result.value,
        targetText: '',
      });
    },
    [addToast, t, addScanCutouts, onImport, show]
  );

  // Drain the scans that arrived behind another one, until one of them takes
  // the screen: a scan that is added at once leaves the stage as it is, so
  // nothing else would start the next one.
  useEffect(() => {
    while (stageRef.current.kind === 'awaiting') {
      const next = pendingScansRef.current.shift();
      if (!next) return;
      ingestSvg(next.svg, next.source);
    }
  }, [stage.kind, ingestSvg]);

  const handleFile = useCallback(
    (file: File) => {
      if (file.size > MAX_SVG_FILE_SIZE) {
        addToast(t('toast.scanImport.fileTooLarge'), 'error');
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') ingestSvg(reader.result);
      };
      reader.onerror = () => addToast(t('toast.scanImport.parseFailed'), 'error');
      reader.readAsText(file);
    },
    [addToast, t, ingestSvg]
  );

  // The sheet is printed on the computer, not the phone, so the offer belongs
  // here rather than on the capture page.
  const handleDownloadSheet = useCallback(() => {
    primeExportFolder();
    const svg = buildCalibrationSheetSvg({
      title: t('binDesigner.cutouts.scanImport.sheetTitle'),
      printHint: t('binDesigner.cutouts.scanImport.sheetPrintHint'),
      placeHint: t('binDesigner.cutouts.scanImport.sheetPlaceHint'),
    });
    void deliverExport(new Blob([svg], { type: 'image/svg+xml' }), CALIBRATION_SHEET_FILENAME);
    trackEvent('scan_calibration_sheet_download');
  }, [t]);

  const handleDownloadStrips = useCallback(() => {
    primeExportFolder();
    const svg = buildMeasuringStripsSvg({
      title: t('binDesigner.cutouts.scanImport.stripsTitle'),
      printHint: t('binDesigner.cutouts.scanImport.stripsPrintHint'),
      placeHint: t('binDesigner.cutouts.scanImport.stripsPlaceHint'),
    });
    void deliverExport(new Blob([svg], { type: 'image/svg+xml' }), MEASURING_STRIPS_FILENAME);
    trackEvent('scan_measuring_strips_download');
  }, [t]);

  const handleConfirm = useCallback(() => {
    if (stage.kind !== 'review') return;
    const targetMm = scaleTargetMm(stage.targetText);
    if (targetMm === null) return;

    const rescaled = rescaleToLongestMm(stage.parsed.specs, stage.parsed.sized.longest, targetMm);
    const count = addScanCutouts(rescaled);
    trackEvent('scan_import', { success: true, shape_count: count, target_mm: targetMm });
    addToast(t('toast.scanImport.success', { count }), 'success');
    setAdded((n) => n + count);
    setStage({ kind: 'awaiting' });
  }, [stage, addScanCutouts, addToast, t]);

  const handleLand = useCallback(() => {
    if (stage.kind !== 'landing') return;
    // The bin grows for a scan that it cannot hold, as the preview says.
    const count = addToCutouts(stage.specs, undefined, { grow: true });
    trackEvent('scan_import', { success: true, shape_count: count, source: 'phone_mm' });
    addToast(t('toast.scanImport.success', { count }), 'success');
    setAdded((n) => n + count);
    setStage({ kind: 'awaiting' });
  }, [stage, addToCutouts, addToast, t]);

  // Each stage swap unmounts the focused control. Into the preview, focus goes
  // to the preview itself: not to its button, where a key already on its way
  // would add the scan. Back out, it goes to the control a route swap uses.
  const lastKind = useRef(stage.kind);
  useEffect(() => {
    const from = lastKind.current;
    lastKind.current = stage.kind;
    if (from === stage.kind) return;
    if (stage.kind === 'landing') landingRef.current?.focus();
    else if (stage.kind === 'awaiting') {
      (route === 'phone' ? backButtonRef : phoneCardRef).current?.focus();
    }
  }, [stage.kind, route]);

  // One handoff session from picking the phone route until the dialog closes,
  // so several tools can be scanned in a row; the scale-confirm step pauses on
  // its own UI, not the poll.
  const scan = useScanSession(open && phoneStarted, ingestSvg, sessionAttempt);

  const targetMm = stage.kind === 'review' ? scaleTargetMm(stage.targetText) : null;
  const targetValid = targetMm !== null;

  return (
    <>
      <Dialog.Root open={open} onClose={handleClose} size="md">
        <Dialog.Header
          title={t('binDesigner.cutouts.scanImport.title')}
          closeAriaLabel={t('common.closeDialog')}
        />
        <Dialog.Body>
          {stage.kind === 'awaiting' ? (
            <div className="flex flex-col items-center gap-4 py-2 text-center">
              {added > 0 && (
                <p className="flex w-full items-center justify-center gap-2 rounded-lg border border-success/40 bg-success/10 px-3 py-2 text-sm text-success">
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                    className="shrink-0"
                  >
                    <path d="M20 6L9 17l-5-5" />
                  </svg>
                  {t('binDesigner.cutouts.scanImport.added', { count: added })}
                </p>
              )}
              {route === 'choose' ? (
                <ScanRouteChoice
                  phoneCardRef={phoneCardRef}
                  onPhone={() => {
                    if (scan.phase === 'unavailable' || scan.phase === 'expired') {
                      setSessionAttempt((n) => n + 1);
                    }
                    setPhoneStarted(true);
                    focusOnRoute.current = true;
                    setRoute('phone');
                  }}
                  onComputer={() => setTracing(true)}
                />
              ) : (
                <ScanPhoneRoute
                  scan={scan}
                  backButtonRef={backButtonRef}
                  onBack={() => {
                    focusOnRoute.current = true;
                    setRoute('choose');
                  }}
                  onDownloadSheet={handleDownloadSheet}
                  onDownloadStrips={handleDownloadStrips}
                />
              )}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => fileInputRef.current?.click()}
                className="text-content-tertiary"
              >
                {t('binDesigner.cutouts.scanImport.upload')}
              </Button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".svg,image/svg+xml"
                hidden
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleFile(file);
                  e.target.value = '';
                }}
              />
            </div>
          ) : stage.kind === 'landing' ? (
            <div ref={landingRef} tabIndex={-1} className="outline-none">
              <ScanLandingPreview specs={stage.specs} />
            </div>
          ) : (
            <ScanScaleField
              svg={stage.svg}
              parsed={stage.parsed}
              targetText={stage.targetText}
              onChange={(text) => setStage({ ...stage, targetText: text })}
            />
          )}
        </Dialog.Body>
        <Dialog.Footer>
          {stage.kind === 'review' ? (
            <>
              <Button type="button" variant="ghost" onClick={() => setStage({ kind: 'awaiting' })}>
                {t('binDesigner.cutouts.scanImport.back')}
              </Button>
              <Button type="button" variant="ghost" onClick={handleClose}>
                {t('common.cancel')}
              </Button>
              <Button
                type="button"
                variant="primary"
                disabled={!targetValid}
                onClick={handleConfirm}
              >
                {t('binDesigner.cutouts.scanImport.add')}
              </Button>
            </>
          ) : stage.kind === 'landing' ? (
            <>
              <Button type="button" variant="ghost" onClick={() => setStage({ kind: 'awaiting' })}>
                {t('binDesigner.cutouts.scanImport.landing.discard')}
              </Button>
              <Button type="button" variant="primary" onClick={handleLand}>
                {t('binDesigner.cutouts.scanImport.add')}
              </Button>
            </>
          ) : added > 0 ? (
            <Button type="button" variant="primary" onClick={handleClose}>
              {t('binDesigner.cutouts.scanImport.done')}
            </Button>
          ) : (
            <Button type="button" variant="ghost" onClick={handleClose}>
              {t('common.cancel')}
            </Button>
          )}
        </Dialog.Footer>
      </Dialog.Root>
      {/* Outside the dialog's tree: events from a portal still bubble through
        React parents, and this one's would reach the dialog's handlers. */}
      {open && (tracing || photo) && (
        <Suspense fallback={null}>
          <TraceView
            open
            initialPhoto={photo}
            onClose={() => {
              setTracing(false);
              onPhotoDone?.();
            }}
            onTraced={(svg) => ingestSvg(svg, 'desktop')}
            onAskedAi={onImport ? undefined : handleAskedAi}
          />
        </Suspense>
      )}
    </>
  );
}
