/**
 * The phone's scan flow: photograph one or more tools, find every one
 * in-browser (the colour segmenter, each outline then redrawn by the
 * tap-prompted model), let the user remove or retap, then hand the outlines on
 * as one SVG through `onUse`. The photo leaves the device only for the GPU
 * trace, when the reader allows it (`useServerSharpen`).
 *
 * When a size reference is in frame (the printed calibration sheet, or a
 * wallet card) the outline is rectified to true millimetres; otherwise it is a
 * pixel outline and whoever receives it has to ask for one real dimension.
 *
 * Runs as the `/scan/:token` page, which uploads to the desktop's session, and
 * inside the bin designer on phones, which adds the tools to the open bin.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, Spinner } from '@/design-system';
import { FeatureToggle } from '@/shared/components/FeatureToggle';
import { useTranslation } from '@/i18n';
import { isOk } from '@/core/result';
import {
  withReference,
  decodeImageToCanvas,
  decodedPhoto,
  detectReference,
  imageDataFromCanvas,
  preloadSegmenter,
  cardPerspectiveSkew,
  toolLengthReference,
  STEEP_CARD_SKEW,
  type Point,
} from '@/shared/scanTrace';
import {
  cardOptions,
  CardSizeEditor,
  PaperSizeSwitch,
  loadCardSize,
  saveCardSize,
  ScanToolList,
  shownPaperChoice,
  shownShapes,
  svgFromShapes,
  traceAll,
  traceTap,
  visibleShapes,
  withoutShape,
  withPaperChoice,
  type CardSizeMm,
  type PaperChoice,
  TraceExportMenu,
  toolsFromShapes,
  toolsGained,
} from '../..';
import { ProgressSteps, CaptureGuide, ReviewHint, SentScreen } from './ScanCaptureGuide';
import { useServerTraceUpload, useServerTraceWake } from '../../useServerTraceWake';
import { serverTraceAllowed, serverTraceUnasked } from '../../serverTraceConsent';
import { ScanPhoto } from './ScanPhoto';
import { ScanScaleStatus } from './ScanScaleStatus';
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
import { useScanSharpen } from './useScanSharpen';
import type { Step } from './ScanCaptureGuide';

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
}

export function ScanCaptureFlow({ onUse, layout }: ScanCaptureFlowProps) {
  const t = useTranslation();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const [status, setStatus] = useState<Status>({ kind: 'capture' });
  const [cardSize, setCardSize] = useState<CardSizeMm>(loadCardSize);
  const [keepHoles, setKeepHoles] = useState(false);
  // The user's word on the sheet under the tools; null until they give one.
  const [paper, setPaper] = useState<PaperChoice | null>(null);
  // The listed tool the reader points at, which the photo draws with its size.
  const [pointed, setPointed] = useState<number | null>(null);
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

  // Warm the model while the user reads the guidance and frames the shot, so
  // the first segmentation isn't gated on the download.
  useEffect(() => {
    preloadSegmenter();
  }, []);

  // Revoke the object URL when it changes or the page unmounts.
  const photoUrl =
    status.kind === 'review' || status.kind === 'serverOnly' ? status.photoUrl : null;
  useEffect(() => {
    if (!photoUrl) return;
    return () => URL.revokeObjectURL(photoUrl);
  }, [photoUrl]);

  const handleFile = useCallback(
    async (file: File) => {
      resetSharpen();
      setStatus({ kind: 'processing' });
      let canvas: HTMLCanvasElement;
      try {
        canvas = await decodeImageToCanvas(file);
      } catch {
        setStatus({ kind: 'error', messageKey: 'scan.error.decode' });
        return;
      }
      const image = imageDataFromCanvas(canvas);
      // A HEIC photo this browser cannot show goes on as the JPEG it was decoded from.
      const shown = decodedPhoto(canvas)?.blob ?? file;
      setPaper(null);
      setSheet(null);
      const options = cardOptions(cardSize);
      const traced = await traceAll(canvas, image, options);
      const input = { canvas, image, foundByItself: true, options };
      if (!isOk(traced)) {
        // The server can still look, when the reader allows it or may be offered it.
        if (!(await serverTraceAllowed()) && !(await serverTraceUnasked())) {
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

  // `index` counts the tools on screen, judged as the list judges them.
  const handleRemove = useCallback(
    (index: number) => {
      setStatus((prev) => {
        if (prev.kind !== 'review' || busy(prev)) return prev;
        const rectified = shownScene(prev, cardSize);
        const listed = shownShapes(rectified.shapes, keepHoles, rectified.units);
        const at = listed.at(index);
        const gone = at && prev.scene.shapes[at.index];
        if (listed.length < 2 || !gone) return prev;
        return {
          ...prev,
          scene: { ...prev.scene, shapes: withoutShape(prev.scene.shapes, gone) },
          previous: snapshotOf(prev, paper),
        };
      });
      setPointed(null);
    },
    [keepHoles, cardSize, paper]
  );

  // The reader knows how long one tool is: a ruler along it sizes every tool.
  const handleSetLength = useCallback(
    (index: number, lengthMm: number) => {
      setStatus((prev) => {
        if (prev.kind !== 'review' || busy(prev)) return prev;
        const rectified = shownScene(prev, cardSize);
        const at = shownShapes(rectified.shapes, keepHoles, rectified.units).at(index);
        const tool = at && prev.scene.shapes[at.index];
        const scale = tool && toolLengthReference(tool.imagePoints, lengthMm);
        return scale ? { ...prev, scale, previous: snapshotOf(prev, paper, 'scale') } : prev;
      });
      // A new scale can reorder the list, so the pointed row would name another tool.
      setPointed(null);
    },
    [keepHoles, cardSize, paper]
  );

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
    const svg = svgFromShapes(sending, rectified.units, keepHoles);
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
      : status.kind === 'review'
        ? 'review'
        : 'capture';

  const shown = useMemo(
    () => visibleShapes(scene?.shapes ?? [], keepHoles, scene?.units ?? 'px'),
    [scene, keepHoles]
  );
  const toolCount = shown.length;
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
      className={`flex flex-col bg-surface text-content ${
        layout === 'page' ? 'h-[100dvh] min-h-[100dvh]' : 'h-full min-h-0'
      }`}
      style={layout === 'page' ? { paddingTop: 'env(safe-area-inset-top)' } : undefined}
    >
      <header className="shrink-0 px-5 pt-4 pb-3">
        {layout === 'page' && (
          <h1 className="text-center text-lg font-semibold">{t('scan.title')}</h1>
        )}
        <ProgressSteps
          current={step}
          labels={[t('scan.step.capture'), t('scan.step.review'), t('scan.step.done')]}
        />
      </header>

      <main className="flex flex-1 flex-col overflow-y-auto overscroll-contain">
        <div className="m-auto flex w-full flex-col items-center px-5 py-4">
          {status.kind === 'capture' && <CaptureGuide t={t} serverUpload={serverUpload} />}

          {status.kind === 'processing' && (
            <div className="flex flex-col items-center gap-3 py-16 text-content-secondary">
              <Spinner size="md" />
              <p className="text-sm">{t('scan.processing')}</p>
            </div>
          )}

          {status.kind === 'serverOnly' && (
            <div className="flex w-full max-w-md flex-col items-center gap-3">
              <ScanPhoto
                photoUrl={status.photoUrl}
                image={status.image}
                sharpen={sharpenState}
                trace={null}
                {...serverActions}
              />
            </div>
          )}

          {status.kind === 'review' && scene && (
            <div className="flex w-full max-w-md flex-col items-center gap-3">
              <ScanPhoto
                photoUrl={status.photoUrl}
                image={status.image}
                sharpen={sharpenState}
                trace={{
                  scene,
                  shapes: shown,
                  canSwitch: status.parked !== null && !busy(status),
                  gained: toolsGained(status.device, status.served, keepHoles),
                  keepHoles,
                  onServer: status.fromServer,
                  redrawing: status.resegmenting,
                  pointed,
                }}
                onTap={status.canRefine ? handleTap : undefined}
                {...serverActions}
              />

              {status.previous && (
                <Button
                  type="button"
                  variant="ghost"
                  size="md"
                  className="self-end"
                  disabled={busy(status)}
                  onClick={handleUndo}
                >
                  {t('scan.review.undo')}
                </Button>
              )}

              <ScanScaleStatus
                scene={scene}
                shown={shown}
                cardSteep={cardSteep}
                onNotCard={busy(status) ? undefined : handleNotCard}
                onSetLength={busy(status) ? undefined : (mm) => handleSetLength(0, mm)}
              />

              {scene.card && <CardSizeEditor size={cardSize} onChange={handleCardSize} />}

              {paperShown && <PaperSizeSwitch value={paperShown} onChange={handlePaper} />}

              {holesFound && (
                <div className="w-full">
                  <FeatureToggle
                    label={t('scan.review.keepHoles')}
                    info={t('scan.review.keepHolesHint')}
                    checked={keepHoles}
                    onChange={() => setKeepHoles(!keepHoles)}
                    disabled={busy(status)}
                    variant="mobile"
                  />
                </div>
              )}

              {toolCount > 1 && (
                <ScanToolList
                  shapes={shown}
                  units={scene.units}
                  disabled={busy(status)}
                  onRemove={handleRemove}
                  pointed={pointed}
                  onPoint={setPointed}
                  onSetLength={handleSetLength}
                />
              )}

              <ReviewHint t={t} canRefine={status.canRefine} many={toolCount > 1} />
            </div>
          )}

          {status.kind === 'sent' && <SentScreen t={t} count={status.count} />}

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

      {status.kind !== 'processing' && status.kind !== 'finished' && (
        <footer className="shrink-0 border-t border-stroke-subtle bg-surface px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
          {status.kind === 'capture' && (
            <div className="flex flex-col gap-2">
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
            <TraceExportMenu
              tools={exportTools}
              source="phone"
              trigger="download"
              placement="top-start"
              fullWidth
              disabled={status.sending || status.resegmenting}
            />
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
                disabled={status.sending || status.resegmenting || toolCount === 0}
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
