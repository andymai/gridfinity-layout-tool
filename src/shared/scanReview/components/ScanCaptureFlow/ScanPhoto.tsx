import { useRef, useState } from 'react';
import { Spinner, cn } from '@/design-system';
import { useTranslation } from '@/i18n';
import type { ImageDataLike, Point, SceneShape, SceneTrace } from '@/shared/scanTrace';
import { ScanOverlay } from '../ScanOverlay';
import { ServerTraceLayer } from '../ServerTraceLayer';
import { ServerTraceStatus } from '../ServerTraceStatus';
import type { OfferAnswer, SharpenState } from '../../useServerSharpen';

export interface ScanPhotoTrace {
  readonly scene: SceneTrace;
  readonly shapes: readonly SceneShape[];
  /** The other trace's tools, for Compare; null when there is none. */
  readonly other: readonly SceneShape[] | null;
  readonly keepHoles: boolean;
  readonly onServer: boolean;
  readonly redrawing: boolean;
}

interface ScanPhotoProps {
  readonly photoUrl: string;
  readonly image: ImageDataLike;
  readonly sharpen: SharpenState;
  /** The trace to draw; null while only the server traces the photo. */
  readonly trace: ScanPhotoTrace | null;
  /** Where the reader tapped, as a share of the photo's width and height. A tap does nothing without it. */
  readonly onTap?: (seed: Point) => void;
  readonly onOffer?: (answer: OfferAnswer) => void;
  readonly onKeep?: () => void;
  readonly onRetry?: () => void;
}

/** The scan's photo with its outlines and the server's live trace, under the server's status line. */
export function ScanPhoto({
  photoUrl,
  image,
  sharpen,
  trace,
  onTap,
  onOffer,
  onKeep,
  onRetry,
}: ScanPhotoProps) {
  const t = useTranslation();
  const box = useRef<HTMLDivElement | null>(null);
  const [comparing, setComparing] = useState(false);

  const tap = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = box.current?.getBoundingClientRect();
    if (!onTap || !rect || rect.width === 0 || rect.height === 0) return;
    onTap({ x: (e.clientX - rect.left) / rect.width, y: (e.clientY - rect.top) / rect.height });
  };
  const reference = trace?.scene.reference;

  return (
    // On a phone the photo is small, so the status sits above it, not on it.
    <div className="flex w-full flex-col items-start gap-2">
      <ServerTraceStatus
        state={sharpen}
        comparing={comparing}
        onCompare={setComparing}
        canCompare={(trace?.other ?? null) !== null}
        onServer={trace?.onServer ?? false}
        onOffer={onOffer}
        onKeep={onKeep}
        onRetry={onRetry}
      />
      <div
        ref={box}
        onPointerDown={onTap ? tap : undefined}
        className={cn(
          'relative w-full overflow-hidden rounded-xl border border-stroke',
          onTap && 'cursor-pointer'
        )}
      >
        <img
          src={photoUrl}
          alt={t('scan.photoAlt')}
          className="block h-auto w-full select-none"
          draggable={false}
        />
        {trace && (
          <ScanOverlay
            image={image}
            scene={trace.scene}
            shapes={(comparing && trace.other) || trace.shapes}
            keepHoles={trace.keepHoles}
            sheet={reference?.kind === 'paper' ? reference.paper.corners : undefined}
          />
        )}
        <ServerTraceLayer width={image.width} height={image.height} state={sharpen} />
        {trace?.redrawing && (
          <div className="absolute inset-0 flex items-center justify-center bg-surface/40">
            <Spinner size="sm" />
          </div>
        )}
      </div>
    </div>
  );
}
