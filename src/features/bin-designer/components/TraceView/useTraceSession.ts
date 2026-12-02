import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isOk } from '@/core/result';
import {
  decodeImageToCanvas,
  decodedPhoto,
  detectReference,
  imageDataFromCanvas,
  preloadSegmenter,
  withCardSize,
  withReference,
  type ImageDataLike,
  type Point,
  type SceneReference,
  type SceneShape,
  type SceneTrace,
  type SceneTraceOptions,
} from '@/shared/scanTrace';
import {
  cardOptions,
  loadCardSize,
  saveCardSize,
  shownShapes,
  svgFromCleaned,
  svgFromShapes,
  toolsFromShapes,
  comparedTrace,
  traceAll,
  traceTap,
  useServerSharpen,
  visibleShapes,
  withoutShape,
  withPaperChoice,
  type CardSizeMm,
  type CleanedTool,
  type PaperChoice,
  type SharpenInput,
  type OfferAnswer,
  type SharpenState,
} from '@/shared/scanReview';
import { useTraceCleanup, type TraceCleanup } from './traceCleanup';

export interface TracePhoto {
  /** The decoded, downscaled photo: the model's input and the tracer's frame. */
  readonly canvas: HTMLCanvasElement;
  readonly image: ImageDataLike;
  readonly url: string;
}

/**
 * What the undone step did: `edit`, a tap, a removal or a new sensitivity;
 * `scale`, a scale set in place; `search`, a new place to look for the tools,
 * which started a new server run.
 */
type UndoStep = 'edit' | 'scale' | 'search';

/** What an undo puts back: the outlines and the settings they were traced with. */
interface Snapshot {
  readonly step: UndoStep;
  readonly scene: SceneTrace;
  readonly auto: SceneReference | null;
  readonly manual: boolean;
  readonly region: readonly Point[] | null;
  readonly sensitivity: number;
  readonly paper: PaperChoice | null;
  readonly fromServer: boolean;
  readonly device: SceneTrace | null;
  readonly served: SceneTrace | null;
}

interface Session {
  readonly photo: TracePhoto | null;
  readonly loading: boolean;
  readonly failed: boolean;
  readonly scene: SceneTrace | null;
  /** The state before the last change, so a bad redraw can be undone. */
  readonly previous: Snapshot | null;
  readonly canRefine: boolean;
  /** A trace or redraw is under way, so the outlines must hold still. */
  readonly working: boolean;
  /** The photo's own reference, kept while one the user set stands in for it. */
  readonly auto: SceneReference | null;
  /** The scene's reference is one the user set, so a tap must not re-solve it. */
  readonly manual: boolean;
  readonly region: readonly Point[] | null;
  readonly sensitivity: number;
  /** The user's word on the sheet under the tools; null until they give one. */
  readonly paper: PaperChoice | null;
  /** The device's trace of the search: the server's takes its place while it is still shown. */
  readonly device: SceneTrace | null;
  /** The server's trace of the search, once it comes. */
  readonly served: SceneTrace | null;
  /** The scene shown starts from the server's trace, not the device's. */
  readonly fromServer: boolean;
}

const START: Session = {
  photo: null,
  loading: false,
  failed: false,
  scene: null,
  previous: null,
  canRefine: true,
  working: false,
  auto: null,
  manual: false,
  region: null,
  sensitivity: 0,
  paper: null,
  device: null,
  served: null,
  fromServer: false,
};

const snapshot = (s: Session, step: UndoStep = 'edit'): Snapshot | null =>
  s.scene
    ? {
        step,
        scene: s.scene,
        auto: s.auto,
        manual: s.manual,
        region: s.region,
        sensitivity: s.sensitivity,
        paper: s.paper,
        fromServer: s.fromServer,
        device: s.device,
        served: s.served,
      }
    : null;

/** The session with its redraw over: a server trace that waited on it takes its place now. */
const settled = (s: Session): Session =>
  s.served && s.scene === s.device && s.served !== s.scene
    ? { ...s, working: false, scene: s.served, fromServer: true }
    : { ...s, working: false };

/**
 * The session an undo puts back; `options` are those it goes back to. An edit
 * keeps the traces behind Compare, as the server's may have come after it. A
 * scale gives its own back, and sizes a server trace that came after it by the
 * old scale. A search gives back its own traces.
 */
function undone(s: Session, previous: Snapshot, options: SceneTraceOptions): Session {
  const { step, ...settings } = previous;
  const back = { ...s, ...settings, previous: null };
  switch (step) {
    case 'edit':
      return { ...back, device: s.device, served: s.served };
    case 'scale':
      return {
        ...back,
        served:
          settings.served ??
          (s.served && withReference(s.served, settings.scene.reference, options)),
      };
    case 'search':
      return back;
  }
}

/** A scene with no tools yet, sized by `reference`, for a tap to add to. */
function emptyScene(reference: SceneReference | null, options: SceneTraceOptions): SceneTrace {
  const blank = { shapes: [], units: 'px', card: null, grid: null, reference: null } as const;
  return withReference(blank, reference, options);
}

/** Marked paper is where the tools are looked for, so it changes what a trace finds. */
const searchesPaper = (reference: SceneReference | null): boolean => reference?.kind === 'paper';

export interface TraceSession {
  readonly photo: TracePhoto | null;
  readonly loading: boolean;
  readonly failed: boolean;
  readonly working: boolean;
  readonly canRefine: boolean;
  /** The scene as shown: card-sized, every tool still in it. */
  readonly scene: SceneTrace | null;
  /** The tools the list shows and Add sends. */
  readonly shapes: readonly SceneShape[];
  readonly holesFound: boolean;
  readonly canUndo: boolean;
  readonly manual: boolean;
  readonly hasAuto: boolean;
  readonly region: readonly Point[] | null;
  readonly sensitivity: number;
  readonly paper: PaperChoice | null;
  readonly keepHoles: boolean;
  readonly cardSize: CardSizeMm;
  readonly load: (file: Blob) => Promise<void>;
  readonly setPaper: (choice: PaperChoice) => void;
  readonly setRegion: (region: readonly Point[] | null) => void;
  readonly setSensitivity: (value: number) => void;
  readonly commitSensitivity: (value: number) => void;
  readonly setScale: (reference: SceneReference | null) => void;
  readonly tap: (seed: Point) => void;
  readonly remove: (index: number) => void;
  readonly undo: () => void;
  readonly setKeepHoles: (keep: boolean) => void;
  readonly setCardSize: (size: CardSizeMm) => void;
  readonly cleanup: TraceCleanup;
  /** The server trace's progress, for the status line and the live layer. */
  readonly sharpen: SharpenState;
  readonly answerOffer: (answer: OfferAnswer) => void;
  /** Stops the server run and keeps the device's trace. */
  readonly keepDevice: () => void;
  readonly retrySharpen: () => void;
  /** The scene shown starts from the server's trace. */
  readonly fromServer: boolean;
  /** The other trace for Compare, the device's or the server's; null when there is none. */
  readonly other: readonly SceneShape[] | null;
  /** The shown tools as the SVG the phone would upload, or null when they cannot be added. */
  readonly traced: () => string | null;
  /** The shown tools, cleaned, to save as files; null when they cannot be added. */
  readonly exportTools: readonly CleanedTool[] | null;
}

export function useTraceSession(): TraceSession {
  const [session, setSession] = useState<Session>(START);
  const [keepHoles, setKeepHoles] = useState(false);
  const [cardSize, setCardSizeState] = useState<CardSizeMm>(loadCardSize);
  // Each pass takes a ticket; a result lands only while its ticket is the latest,
  // so a photo, region or scale changed mid-pass never takes a stale outline.
  const ticket = useRef(0);
  // Where the slider sits mid-drag; the session keeps the value last traced with.
  const [dragging, setDragging] = useState<number | null>(null);
  const {
    state: sharpen,
    start,
    reset: resetSharpen,
    restore,
    answerOffer,
    keep: keepDevice,
    retry: retrySharpen,
  } = useServerSharpen();

  useEffect(() => {
    preloadSegmenter();
    // A closed view drops whatever it had in flight, so no photo is decoded
    // into a URL nothing will revoke.
    return () => {
      ticket.current += 1;
    };
  }, []);

  const photoUrl = session.photo?.url ?? null;
  useEffect(() => {
    if (!photoUrl) return;
    return () => URL.revokeObjectURL(photoUrl);
  }, [photoUrl]);

  const options = useCallback(
    (
      region: readonly Point[] | null,
      sensitivity: number,
      paper: PaperChoice | null
    ): SceneTraceOptions =>
      withPaperChoice(
        { ...cardOptions(cardSize), sensitivity, ...(region ? { region } : {}) },
        paper
      ),
    [cardSize]
  );

  // The server's trace takes the device's place while the reader has not
  // changed it; after a change it waits behind Compare.
  const startSharpen = useCallback(
    (input: SharpenInput) =>
      start(input, (sharpened) => {
        if (!sharpened) return;
        setSession((s) => {
          if (!s.scene) return s;
          // A scale the reader set while the server worked still sizes its tools.
          const served = s.manual
            ? withReference(sharpened, s.scene.reference, options(s.region, s.sensitivity, s.paper))
            : sharpened;
          return s.scene === s.device && !s.working
            ? { ...s, served, scene: served, fromServer: true }
            : { ...s, served };
        });
      }),
    [start, options]
  );

  const load = useCallback(
    async (file: Blob) => {
      const mine = ++ticket.current;
      // A new photo takes over from any redraw, whose result it will drop.
      setSession((s) => ({ ...s, loading: true, failed: false, working: false }));
      resetSharpen();
      let canvas: HTMLCanvasElement;
      try {
        canvas = await decodeImageToCanvas(file);
      } catch {
        if (mine === ticket.current) setSession((s) => ({ ...s, loading: false, failed: true }));
        return;
      }
      const image = imageDataFromCanvas(canvas);
      const opts = options(null, 0, null);
      const auto = detectReference(image, opts);
      const traced = await traceAll(canvas, image, opts, auto);
      if (mine !== ticket.current) return;
      const scene = isOk(traced) ? traced.value.scene : emptyScene(auto, opts);
      setSession({
        ...START,
        // A HEIC photo this browser cannot show goes on as the JPEG it was decoded from.
        photo: { canvas, image, url: URL.createObjectURL(decodedPhoto(canvas)?.blob ?? file) },
        scene,
        device: scene,
        canRefine: isOk(traced) ? traced.value.canRefine : true,
        auto,
      });
      startSharpen({
        canvas,
        image,
        hints: scene.shapes,
        reference: auto,
        foundByItself: true,
        options: opts,
      });
    },
    [options, startSharpen, resetSharpen]
  );

  // A new search area is a new trace for the server too. Sensitivity only
  // tunes the device's trace, so a change to it is the reader's edit.
  const retrace = useCallback(
    (
      region: readonly Point[] | null,
      sensitivity: number,
      reference: SceneReference | null,
      manual: boolean,
      paper: PaperChoice | null = session.paper,
      newSearch = true
    ) => {
      const { photo, scene } = session;
      if (!photo || !scene) return;
      const mine = ++ticket.current;
      const before = snapshot(session, newSearch ? 'search' : 'edit');
      setSession((s) => ({ ...s, region, sensitivity, paper, working: true }));
      const opts = options(region, sensitivity, paper);
      void traceAll(photo.canvas, photo.image, opts, reference).then((traced) => {
        if (mine !== ticket.current) return;
        const next = isOk(traced) ? traced.value.scene : emptyScene(reference, opts);
        setSession((s) => ({
          ...s,
          scene: next,
          previous: before,
          canRefine: isOk(traced) ? traced.value.canRefine && s.canRefine : s.canRefine,
          manual,
          working: false,
          fromServer: false,
          ...(newSearch ? { device: next, served: null } : {}),
        }));
        if (newSearch) {
          startSharpen({
            canvas: photo.canvas,
            image: photo.image,
            hints: next.shapes,
            reference,
            foundByItself: !manual,
            options: opts,
          });
        }
      });
    },
    [session, options, startSharpen]
  );

  const reference = session.scene?.reference ?? null;

  const setRegion = useCallback(
    (region: readonly Point[] | null) =>
      retrace(region, session.sensitivity, reference, session.manual),
    [retrace, session.sensitivity, session.manual, reference]
  );

  const setSensitivity = useCallback((value: number) => setDragging(value), []);
  const commitSensitivity = useCallback(
    (value: number) => {
      setDragging(null);
      retrace(session.region, value, reference, session.manual, session.paper, false);
    },
    [retrace, session.region, session.manual, session.paper, reference]
  );

  // The sheet bounds the search, so a new word on it traces the photo again.
  const setPaper = useCallback(
    (choice: PaperChoice) => {
      const { photo, region, sensitivity, working } = session;
      if (!photo || working) return;
      const auto = detectReference(photo.image, options(region, sensitivity, choice));
      setSession((s) => ({ ...s, auto }));
      retrace(region, sensitivity, auto, false, choice);
    },
    [session, retrace, options]
  );

  // A hand-set scale re-sizes the outlines in place, keeping every edit; one
  // that moves where the tools are looked for traces them again.
  const setScale = useCallback(
    (next: SceneReference | null) => {
      const { scene, region, sensitivity, paper } = session;
      if (!scene) return;
      const manual = next !== null;
      const auto = session.manual ? session.auto : scene.reference;
      const target = next ?? auto;
      if (region === null && (searchesPaper(target) || searchesPaper(scene.reference))) {
        setSession((s) => ({ ...s, auto }));
        retrace(region, sensitivity, target, manual);
        return;
      }
      ++ticket.current;
      const opts = options(region, sensitivity, paper);
      const resized = withReference(scene, target, opts);
      // Compare's traces are sized with it, and an untouched one stays untouched.
      const alongside = (other: SceneTrace | null) =>
        other === scene ? resized : other && withReference(other, target, opts);
      setSession((s) => ({
        ...s,
        auto,
        manual,
        working: false,
        previous: snapshot(session, 'scale'),
        scene: resized,
        device: alongside(s.device),
        served: alongside(s.served),
      }));
    },
    [session, retrace, options]
  );

  const tap = useCallback(
    (seed: Point) => {
      const { photo, scene, region, sensitivity, paper, manual, canRefine, working } = session;
      if (!photo || !scene || !canRefine || working) return;
      const mine = ++ticket.current;
      const before = snapshot(session);
      setSession((s) => ({ ...s, working: true }));
      void traceTap(
        photo.canvas,
        photo.image,
        scene,
        seed,
        options(region, sensitivity, paper),
        manual
      ).then((next) => {
        if (mine !== ticket.current) return;
        setSession((s) =>
          isOk(next)
            ? { ...s, scene: next.value, previous: before, working: false }
            : settled({ ...s, canRefine: next.error !== 'modelFailed' })
        );
      });
    },
    [session, options]
  );

  const sized = useMemo(
    () => (session.scene ? withCardSize(session.scene, cardSize.longMm, cardSize.shortMm) : null),
    [session.scene, cardSize]
  );
  const listed = useMemo(
    () => (sized ? shownShapes(sized.shapes, keepHoles, sized.units) : []),
    [sized, keepHoles]
  );

  const remove = useCallback(
    (index: number) => {
      const { scene, working } = session;
      const at = listed.at(index);
      if (!scene || working || !at) return;
      const gone = scene.shapes[at.index];
      setSession((s) => ({
        ...s,
        scene: { ...scene, shapes: withoutShape(scene.shapes, gone) },
        previous: snapshot(session),
      }));
    },
    [session, listed]
  );

  const undo = useCallback(() => {
    const { previous, working, photo } = session;
    if (!previous || working || !photo) return;
    const opts = options(previous.region, previous.sensitivity, previous.paper);
    const back = undone(session, previous, opts);
    setSession((s) => (s.previous === previous && !s.working ? back : s));
    if (previous.step !== 'search') return;
    // The run for the undone search has nothing to sharpen; the search it goes
    // back to gets its own run again unless its server trace already came.
    if (back.served) {
      restore(back.served);
      return;
    }
    if (!back.device) {
      resetSharpen();
      return;
    }
    startSharpen({
      canvas: photo.canvas,
      image: photo.image,
      hints: back.device.shapes,
      reference: previous.manual ? previous.scene.reference : previous.auto,
      foundByItself: !previous.manual,
      options: opts,
    });
  }, [session, options, resetSharpen, restore, startSharpen]);

  const setCardSize = useCallback((size: CardSizeMm) => {
    setCardSizeState(size);
    saveCardSize(size);
  }, []);

  const listedShapes = useMemo(() => listed.map(({ shape }) => shape), [listed]);

  const otherScene = comparedTrace(session);
  const other = useMemo(() => {
    if (!otherScene) return null;
    const sizedOther = withCardSize(otherScene, cardSize.longMm, cardSize.shortMm);
    return visibleShapes(sizedOther.shapes, keepHoles, sizedOther.units);
  }, [otherScene, cardSize, keepHoles]);
  const cardFrame = useMemo(() => cardOptions(cardSize), [cardSize]);
  const cleanup = useTraceCleanup(sized, listedShapes, keepHoles, cardFrame);

  // Mid-pass, or while a new photo loads, the outlines on hand are not the ones to add.
  const ready =
    sized?.units === 'mm' && listedShapes.length > 0 && !session.working && !session.loading;

  const traced = useCallback((): string | null => {
    if (!ready) return null;
    return cleanup.tools
      ? svgFromCleaned(cleanup.tools)
      : svgFromShapes(listedShapes, 'mm', keepHoles);
  }, [ready, listedShapes, keepHoles, cleanup.tools]);

  const exportTools = useMemo(
    () => (ready ? (cleanup.tools ?? toolsFromShapes(listedShapes, keepHoles)) : null),
    [ready, listedShapes, keepHoles, cleanup.tools]
  );

  return {
    photo: session.photo,
    loading: session.loading,
    failed: session.failed,
    working: session.working,
    canRefine: session.canRefine,
    scene: sized,
    shapes: cleanup.shapes,
    holesFound: sized?.shapes.some((s) => (s.holes?.length ?? 0) > 0 || s.inHole) ?? false,
    canUndo: session.previous !== null && !session.working,
    manual: session.manual,
    hasAuto: (session.manual ? session.auto : reference) !== null,
    region: session.region,
    sensitivity: dragging ?? session.sensitivity,
    paper: session.paper,
    keepHoles,
    cardSize,
    load,
    setPaper,
    setRegion,
    setSensitivity,
    commitSensitivity,
    setScale,
    tap,
    remove,
    undo,
    setKeepHoles,
    setCardSize,
    cleanup,
    traced,
    exportTools,
    sharpen,
    answerOffer,
    keepDevice,
    retrySharpen,
    fromServer: session.fromServer,
    other,
  };
}
