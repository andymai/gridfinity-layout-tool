/**
 * The phone's scan flow: photograph one or more tools, find every one
 * in-browser (the colour segmenter, each outline then redrawn by the
 * tap-prompted model), let the user remove or retap, then hand the outlines on
 * as one SVG through `onUse`. The photo leaves the device only for the GPU
 * trace or the AI trace, when the reader allows it (`useServerSharpen`).
 *
 * When a size reference is in frame (the printed calibration sheet, or a
 * wallet card) the outline is rectified to true millimetres; otherwise it is a
 * pixel outline and whoever receives it has to ask for one real dimension.
 *
 * Runs as the `/scan/:token` page, which uploads to the desktop's session, and
 * inside the bin designer on phones, which adds the tools to the open bin.
 */

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Button } from '@/design-system';
import { useTranslation } from '@/i18n';
import { isOk } from '@/core/result';
import { captureException } from '@/shared/analytics/posthog';
import { painted } from '@/shared/utils/painted';
import {
  withReference,
  decodeImageToCanvas,
  decodedPhoto,
  detectReference,
  imageDataFromCanvas,
  preloadSegmenter,
  cardPerspectiveSkew,
  STEEP_CARD_SKEW,
  type Point,
} from '@/shared/scanTrace';
import {
  cardOptions,
  loadCardSize,
  saveCardSize,
  usePointedTool,
  shownPaperChoice,
  svgFromShapes,
  traceAll,
  traceTap,
  visibleShapes,
  withPaperChoice,
  type CardSizeMm,
  type PaperChoice,
  toolsFromShapes,
  toolsGained,
} from '../..';
import { ProgressSteps, CaptureGuide, ProcessingScreen, SentScreen } from './ScanCaptureGuide';
import { useServerTraceUpload, useServerTraceWake } from '../../useServerTraceWake';
import { serverTraceInPlay } from '../../serverTraceConsent';
import { ScanPhoto } from './ScanPhoto';
import { ScanReviewBar } from './ScanReviewBar';
import { ScanReviewDetails } from './ScanReviewDetails';
import { AiScaleOffer } from '../AiScaleOffer';
import { ServerTraceStatus } from '../ServerTraceStatus';
import { useAiScale } from '../../useAiScale';
import { useListEdits } from './useListEdits';
import { useScanSearch } from './useScanSearch';
import {
  busy,
  idle,
  reviewOf,
  runAfterUndo,
  shownScene,
  snapshotOf,
  undone,
  withSheetResized,
  type Status,
} from './scanStatus';
import { phoneStepOf, type ScanPhoneStep } from '../../scanPhoneStep';
import { useScanSharpen } from './useScanSharpen';
import type { SentTo, Step } from './ScanCaptureGuide';

/**
 * What became of the traced outlines: sent on to another device (the flow
 * shows its done screen), taken in by the caller (which closes the flow), or
 * refused with a message to show.
 */
export type ScanUseOutcome =
  | { readonly kind: 'sent' }
  | { readonly kind: 'taken' }
  | { readonly kind: 'error'; readonly messageKey: string };

interface ScanCaptureFlowProps {
  readonly onUse: (svg: string, count: number) => Promise<ScanUseOutcome>;
  /** `page` fills the phone's screen with its own title; `embedded` sits in a dialog that has one. */
  readonly layout: 'page' | 'embedded';
  /** Hears each step of the scan as the flow reaches it, for a second device that follows along. */
  readonly onStep?: (step: ScanPhoneStep) => void;
  /** Closes the flow after Ask AI took the scan. The way to Ask AI shows only with it. */
  readonly onAskedAi?: () => void;
  readonly sentTo?: SentTo;
}

// The tracer's model downloads on a phone's first scan, and a stalled download must not hold the page.
const MODEL_LIMIT_MS = 60_000;

export function ScanCaptureFlow(props: ScanCaptureFlowProps) {
  const { onUse, layout, onStep, onAskedAi, sentTo = 'computer' } = props;
  const t = useTranslation();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const [status, setStatus] = useState<Status>({ kind: 'capture' });
  const [cardSize, setCardSize] = useState<CardSizeMm>(loadCardSize);
  const [keepHoles, setKeepHoles] = useState(false);
  const [details, setDetails] = useState(false);
  const detailsId = useId();
  // The user's word on the sheet under the tools; null until they give one.
  const [paper, setPaper] = useState<PaperChoice | null>(null);
  useServerTraceWake();
  const serverUpload = useServerTraceUpload();
  const {
    state: sharpenState,
    start: startSharpen,
    reset: resetSharpen,
    restore: restoreSharpen,
    setSheet,
    actions: serverActions,
  } = useScanSharpen(setStatus);
  const search = useScanSearch(setStatus, startSharpen);

  const phoneStep = phoneStepOf(status.kind);
  useEffect(() => {
    if (phoneStep) onStep?.(phoneStep);
  }, [phoneStep, onStep]);

  // Warm the model while the user reads the guidance and frames the shot, so
  // the first segmentation isn't gated on the download.
  useEffect(() => {
    preloadSegmenter();
  }, []);

  // Revoke the object URL when it changes or the page unmounts.
  const photoUrl =
    status.kind === 'review' || status.kind === 'serverOnly' || status.kind === 'processing'
      ? status.photoUrl
      : null;
  useEffect(() => {
    if (!photoUrl) return;
    return () => URL.revokeObjectURL(photoUrl);
  }, [photoUrl]);

  const handleFile = useCallback(
    async (file: File) => {
      resetSharpen();
      setDetails(false);
      const preview = URL.createObjectURL(file);
      setStatus({ kind: 'processing', photoUrl: preview, stage: 'reading' });
      let canvas: HTMLCanvasElement;
      try {
        canvas = await decodeImageToCanvas(file);
      } catch {
        setStatus({ kind: 'error', messageKey: 'scan.error.decode' });
        return;
      }
      setStatus({ kind: 'processing', photoUrl: preview, stage: 'finding' });
      // The trace starts with work that holds the page, so the new line must paint first.
      await painted();
      try {
        const image = imageDataFromCanvas(canvas);
        // A HEIC photo this browser cannot show goes on as the JPEG it was decoded from.
        const shown = decodedPhoto(canvas)?.blob ?? file;
        setPaper(null);
        setSheet(null);
        const options = cardOptions(cardSize);
        const traced = await traceAll(canvas, image, options, undefined, MODEL_LIMIT_MS);
        const input = { canvas, image, foundByItself: true, options };
        if (!isOk(traced) && traced.error === 'slow') {
          setStatus({ kind: 'error', messageKey: 'scan.error.slow' });
          return;
        }
        if (!isOk(traced)) {
          // The server can still look, or be offered, or say why it does not.
          if (!(await serverTraceInPlay())) {
            setStatus({ kind: 'error', messageKey: 'scan.error.noObject' });
            return;
          }
          setStatus({ kind: 'serverOnly', canvas, image, photoUrl: URL.createObjectURL(shown) });
          startSharpen({ ...input, hints: [], reference: detectReference(image, options) });
          return;
        }
        const { scene } = traced.value;
        const photo = { canvas, image, photoUrl: URL.createObjectURL(shown) };
        setStatus(reviewOf(photo, scene, traced.value.canRefine));
        startSharpen({ ...input, hints: scene.shapes, reference: scene.reference });
      } catch (error) {
        captureException(error instanceof Error ? error : new Error(String(error)), {
          source: 'scan-capture-trace',
        });
        setStatus({ kind: 'error', messageKey: 'scan.error.trace' });
      }
    },
    [cardSize, startSharpen, resetSharpen, setSheet]
  );

  // Redraw (or add) the tool the user tapped on the photo.
  const handleTap = useCallback(
    (seed: Point) => {
      setStatus((prev) => {
        if (prev.kind !== 'review' || !prev.canRefine || busy(prev)) return prev;
        const { canvas, image, scene: current, notCard } = prev;
        void (async () => {
          const next = await traceTap(canvas, image, current, seed, {
            ...withPaperChoice(cardOptions(cardSize), paper),
            notCard,
          });
          // Remove and Undo are locked while this runs, so `current` is still the live scene.
          setStatus((s) =>
            s.kind !== 'review'
              ? s
              : isOk(next)
                ? {
                    ...s,
                    scene: next.value,
                    previous: snapshotOf(s, paper),
                    resegmenting: false,
                  }
                : idle(s)
          );
        })();
        return { ...prev, resegmenting: true };
      });
    },
    [cardSize, paper]
  );

  const handlePaper = useCallback(
    (choice: PaperChoice) => {
      if (status.kind !== 'review' || busy(status)) return;
      const was = shownPaperChoice(status.scene.reference, paper);
      setPaper(choice);
      const options = {
        ...withPaperChoice(cardOptions(cardSize), choice),
        notCard: status.notCard,
      };
      setSheet(choice === 'off' ? null : options);
      const sized = withSheetResized(status, options);
      if (choice !== 'off' && was !== 'off') {
        setStatus({ ...sized, previous: snapshotOf(status, paper, 'sheet') });
        return;
      }
      // The sheet bounds the search, so ruling it out or back in finds the tools again.
      search(status, options, choice !== 'off', snapshotOf(status, paper, 'search'), sized.scene);
    },
    [status, cardSize, paper, search, setSheet]
  );

  // The card finder took something else for a card: look again without it.
  const handleNotCard = useCallback(() => {
    const reference = status.kind === 'review' ? status.scene.reference : null;
    if (status.kind !== 'review' || busy(status) || reference?.kind !== 'card') return;
    const notCard = [...status.notCard, reference.card.corners];
    const options = { ...withPaperChoice(cardOptions(cardSize), paper), notCard };
    // A search that finds nothing keeps the tools, but never the card the reader ruled out.
    search(
      { ...status, notCard },
      options,
      true,
      snapshotOf(status, paper, 'search'),
      withReference(status.scene, null, options)
    );
  }, [status, cardSize, paper, search]);

  const {
    remove: handleRemove,
    setLength: handleSetLength,
    setScale: handleSetScale,
  } = useListEdits(setStatus, cardSize, keepHoles, paper);

  // A change of the paper choice is undone with the outlines it replaced.
  const handleUndo = useCallback(() => {
    if (status.kind !== 'review' || !status.previous || busy(status)) return;
    const { previous } = status;
    const options = {
      ...withPaperChoice(cardOptions(cardSize), previous.paper),
      notCard: previous.notCard,
    };
    setPaper(previous.paper);
    setSheet(previous.paper && previous.paper !== 'off' ? options : null);
    const back = undone(status, previous, options);
    setStatus(back);
    const run = runAfterUndo(previous, back, options);
    if (run.kind === 'restore') restoreSharpen(run.scene);
    else if (run.kind === 'start') startSharpen(run.input);
  }, [status, cardSize, setSheet, restoreSharpen, startSharpen]);

  const handleCardSize = useCallback((next: CardSizeMm) => {
    setCardSize(next);
    saveCardSize(next);
  }, []);

  // Applied at the point of use rather than baked into the traced scene: the
  // card's corners are already solved, so a new card size only re-solves the
  // image→mm map. Editing the size stays instant and can't reshape the outline.
  const scene = status.kind === 'review' ? shownScene(status, cardSize) : null;
  const aiScale = useAiScale(
    status.kind === 'review' ? status.canvas : null,
    sharpenState,
    scene?.units ?? null
  );
  const scaleOffer = status.kind === 'review' && !busy(status) ? aiScale.offer : null;

  // Saved on the phone itself, so only once the outlines are in millimetres.
  const exportTools = useMemo(
    () =>
      scene && scene.units === 'mm'
        ? toolsFromShapes(visibleShapes(scene.shapes, keepHoles, scene.units), keepHoles)
        : null,
    [scene, keepHoles]
  );

  const handleUse = useCallback(async () => {
    if (status.kind !== 'review') return;
    const rectified = shownScene(status, cardSize);
    const sending = visibleShapes(rectified.shapes, keepHoles, rectified.units);
    if (sending.length === 0) return;
    const svg = svgFromShapes(sending, rectified.units, keepHoles, rectified.reference);
    const count = sending.length;
    setStatus({ ...status, sending: true });
    const outcome = await onUse(svg, count).catch(() => null);
    // Not sent: a server trace that came meanwhile still counts.
    if (outcome === null) setStatus((s) => (s.kind === 'review' ? idle(s) : s));
    else if (outcome.kind === 'sent') setStatus({ kind: 'sent', count });
    else if (outcome.kind === 'error') setStatus({ kind: 'error', messageKey: outcome.messageKey });
    else setStatus({ kind: 'capture' });
  }, [status, onUse, cardSize, keepHoles]);

  const reset = useCallback(() => {
    resetSharpen();
    setStatus({ kind: 'capture' });
  }, [resetSharpen]);
  // window.close() only works on script-opened tabs, so fall through to a
  // terminal "you can close this tab" screen when the browser ignores it.
  const finish = useCallback(() => {
    window.close();
    setStatus({ kind: 'finished' });
  }, []);

  const step: Step =
    status.kind === 'sent' || status.kind === 'finished'
      ? 'done'
      : // The photo is taken once the app reads it, so the first step shows as done.
        status.kind === 'review' || status.kind === 'processing' || status.kind === 'serverOnly'
        ? 'review'
        : 'capture';

  const shown = useMemo(
    () => visibleShapes(scene?.shapes ?? [], keepHoles, scene?.units ?? 'px'),
    [scene, keepHoles]
  );
  const toolCount = shown.length;
  // The listed tool the reader points at, which the photo draws with its size.
  const { pointed, onPoint } = usePointedTool(shown);
  const holesFound = scene?.shapes.some((s) => (s.holes?.length ?? 0) > 0 || s.inHole) ?? false;

  // A scale set from a tool's length stands in for the sheet until it is undone.
  const paperShown =
    scene && status.kind === 'review' && !status.scale
      ? shownPaperChoice(scene.reference, paper)
      : null;

  const cardSteep =
    scene !== null &&
    scene.card !== null &&
    cardPerspectiveSkew(scene.card.corners) > STEEP_CARD_SKEW;

  return (
    <div
      // The photo keeps a least height. When the parts around it leave less, the flow scrolls and only the buttons stay pinned.
      className={`flex flex-col overflow-y-auto bg-surface text-content ${
        layout === 'page' ? 'h-[100dvh] min-h-[100dvh]' : 'h-full min-h-0'
      }`}
      style={layout === 'page' ? { paddingTop: 'env(safe-area-inset-top)' } : undefined}
    >
      <header className="shrink-0 px-5 pt-4 pb-3">
        {layout === 'page' && (
          <h1 className="text-center text-lg font-semibold">{t('scan.title')}</h1>
        )}
        {sentTo === 'assistant' && step === 'capture' && (
          <p className="pt-1 text-center text-sm text-content-secondary">
            {t('scan.assistant.note')}
          </p>
        )}
        <ProgressSteps
          current={step}
          labels={[t('scan.step.capture'), t('scan.step.review'), t('scan.step.done')]}
        />
      </header>

      <main
        className={`flex flex-1 flex-col overflow-y-auto overscroll-contain [@media(max-height:560px)]:flex-none [@media(max-height:560px)]:overflow-visible ${
          status.kind === 'review' || status.kind === 'serverOnly' ? 'min-h-[12rem]' : ''
        }`}
      >
        {(status.kind === 'serverOnly' || (status.kind === 'review' && scene)) && (
          <div className="flex min-h-[9rem] flex-1 flex-col px-4 py-3 [@media(max-height:560px)]:h-[55dvh] [@media(max-height:560px)]:flex-none">
            <ScanPhoto
              photoUrl={status.photoUrl}
              image={status.image}
              sharpen={sharpenState}
              marks={scaleOffer && [scaleOffer.a, scaleOffer.b]}
              trace={
                status.kind === 'review' && scene
                  ? {
                      scene,
                      shapes: shown,
                      keepHoles,
                      onServer: status.fromServer,
                      redrawing: status.resegmenting,
                      pointed,
                    }
                  : null
              }
              onTap={status.kind === 'review' && status.canRefine ? handleTap : undefined}
            />
            {status.kind === 'review' && status.canRefine && !details && (
              <p className="shrink-0 pt-2 text-center text-xs text-content-tertiary">
                {t(toolCount > 1 ? 'scan.review.tapHintMany' : 'scan.review.tapHint')}
              </p>
            )}
          </div>
        )}
        <div className="m-auto flex w-full flex-col items-center px-5 py-4 empty:hidden">
          {status.kind === 'capture' && <CaptureGuide t={t} serverUpload={serverUpload} />}

          {status.kind === 'processing' && (
            <ProcessingScreen t={t} photoUrl={status.photoUrl} stage={status.stage} />
          )}

          {status.kind === 'sent' && <SentScreen t={t} count={status.count} sentTo={sentTo} />}

          {status.kind === 'finished' && (
            <div className="flex flex-col items-center gap-3 py-16 text-center">
              <p className="text-lg font-medium">{t('scan.finished.title')}</p>
              <p className="max-w-xs text-sm text-content-secondary">{t('scan.finished.body')}</p>
            </div>
          )}

          {status.kind === 'error' && (
            <div className="flex flex-col items-center gap-4 py-16 text-center">
              <p className="max-w-xs text-sm text-content-secondary">{t(status.messageKey)}</p>
            </div>
          )}
        </div>
      </main>

      {status.kind === 'review' && scene && (
        <>
          {scaleOffer && (
            <div className="shrink-0 border-t border-stroke-subtle px-4 pt-2.5">
              <AiScaleOffer offer={scaleOffer} onUse={handleSetScale} onNo={aiScale.refuse} />
            </div>
          )}
          <ScanReviewBar
            scene={scene}
            shown={shown}
            open={details}
            detailsId={detailsId}
            onToggle={() => setDetails(!details)}
            onSetLength={(mm) => handleSetLength(0, mm)}
            onAskedTool={(asking) => onPoint(asking ? 0 : null)}
            onUndo={status.previous ? handleUndo : undefined}
            askAi={onAskedAi && { canvas: status.canvas, onAsked: onAskedAi }}
            disabled={busy(status)}
          />
          {details && (
            <ScanReviewDetails
              id={detailsId}
              scene={scene}
              shown={shown}
              disabled={busy(status)}
              exportDisabled={status.sending || status.resegmenting}
              canRefine={status.canRefine}
              cardSteep={cardSteep}
              cardSize={cardSize}
              paper={paperShown}
              holesFound={holesFound}
              keepHoles={keepHoles}
              exportTools={exportTools}
              pointed={pointed}
              onPoint={onPoint}
              onNotCard={handleNotCard}
              onSetLength={handleSetLength}
              onCardSize={handleCardSize}
              onPaper={handlePaper}
              onKeepHoles={setKeepHoles}
              onRemove={handleRemove}
            />
          )}
        </>
      )}

      {(status.kind === 'review' || status.kind === 'serverOnly') && (
        <ServerTraceStatus
          state={sharpenState}
          onServer={status.kind === 'review' && status.fromServer}
          canSwitch={status.kind === 'review' && status.parked !== null && !busy(status)}
          gained={
            status.kind === 'review' ? toolsGained(status.device, status.served, keepHoles) : null
          }
          className="shrink-0"
          {...serverActions}
        />
      )}

      {status.kind !== 'processing' && status.kind !== 'finished' && (
        <footer className="sticky bottom-0 z-10 shrink-0 border-t border-stroke-subtle bg-surface px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
          {status.kind === 'capture' && (
            <div className="flex flex-col gap-2 [@media(max-height:560px)]:flex-row">
              <Button
                type="button"
                variant="primary"
                size="lg"
                fullWidth
                onClick={() => fileInputRef.current?.click()}
              >
                {t('scan.takePhoto')}
              </Button>
              {/* Second input without `capture`, so the OS offers the gallery /
                  file picker instead of forcing the live camera — lets the user
                  trace an existing photo. */}
              <Button
                type="button"
                variant="secondary"
                size="lg"
                fullWidth
                onClick={() => uploadInputRef.current?.click()}
              >
                {t('scan.uploadPhoto')}
              </Button>
            </div>
          )}

          {status.kind === 'review' && (
            <div className="flex gap-3">
              <Button
                type="button"
                variant="secondary"
                fullWidth
                disabled={busy(status)}
                onClick={reset}
              >
                {t('scan.retake')}
              </Button>
              <Button
                type="button"
                variant="primary"
                fullWidth
                loading={status.sending}
                disabled={status.resegmenting || toolCount === 0 || scene?.units !== 'mm'}
                onClick={() => void handleUse()}
              >
                {status.sending
                  ? t('scan.sending')
                  : toolCount > 1
                    ? t('scan.useMany', { count: toolCount })
                    : t('scan.use')}
              </Button>
            </div>
          )}

          {status.kind === 'sent' && (
            <div className="flex gap-3">
              <Button type="button" variant="secondary" fullWidth onClick={reset}>
                {t('scan.sent.another')}
              </Button>
              <Button type="button" variant="primary" fullWidth onClick={finish}>
                {t('scan.sent.done')}
              </Button>
            </div>
          )}

          {status.kind === 'serverOnly' && (
            <Button type="button" variant="secondary" size="lg" fullWidth onClick={reset}>
              {t('scan.retake')}
            </Button>
          )}

          {status.kind === 'error' && (
            <Button type="button" variant="primary" size="lg" fullWidth onClick={reset}>
              {t('scan.retake')}
            </Button>
          )}
        </footer>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void handleFile(file);
          e.target.value = '';
        }}
      />
      <input
        ref={uploadInputRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void handleFile(file);
          e.target.value = '';
        }}
      />
    </div>
  );
}
